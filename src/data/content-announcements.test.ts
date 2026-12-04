/**
 * 公告数据访问层测试（src/data/content-announcements.ts）
 *
 * 用户故事：作为网页端，我需要公告条与公开列表只返回「消费范围命中」的
 * 公告且不带正文（详情才带正文）；作为管理员，我需要分页列表带派生状态、
 * 置顶优先，并能在删除前判断公告是否被 Banner 引用。
 *
 * @remarks
 * - mock.module("@/db") 隔离数据库连接
 * - select 链用 thenable Proxy 模拟（任意链方法可继续调用、可直接 await）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { announcements, banners } from "@/db/schema/content";

// ─ db mock ──────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock },
}));

/** 每次 select 查询的返回行队列（顺序消费） */
let selectQueue: unknown[][] = [];
/** 查询链调用日志（按调用顺序，用于断言查询构造） */
let chainLog: Array<{ method: string; args: unknown[] }> = [];

/**
 * 构造可 await 的查询链：任意链方法记录调用后返回同一节点，
 * `await` 该节点时返回本次查询的行集。
 *
 * @param rows - 本次查询的返回行
 */
function makeChain(rows: unknown[]): unknown {
  const then = (resolve: (value: unknown) => void) => {
    resolve(rows);
  };
  const proxy = new Proxy(
    {},
    {
      get(_target, key: string) {
        if (key === "then") return then;
        return (...args: unknown[]) => {
          chainLog.push({ method: key, args });
          return proxy;
        };
      },
    },
  );
  return proxy;
}

selectMock.mockImplementation(() => makeChain(selectQueue.shift() ?? []));

// insert 链：insert().values().returning()
const insertReturningMock = mock(async () => []);
const insertValuesMock = mock((_values: Record<string, unknown>) => ({ returning: insertReturningMock }));
insertMock.mockReturnValue({ values: insertValuesMock });

// update 链：update().set().where().returning()
const updateReturningMock = mock(async () => []);
const updateSetMock = mock();
const updateWhereMock = mock();
updateMock.mockReturnValue({ set: updateSetMock });
updateSetMock.mockReturnValue({ where: updateWhereMock });
updateWhereMock.mockReturnValue({ returning: updateReturningMock });

// delete 链：delete().where().returning()
const deleteReturningMock = mock(async () => []);
const deleteWhereMock = mock();
deleteMock.mockReturnValue({ where: deleteWhereMock });
deleteWhereMock.mockReturnValue({ returning: deleteReturningMock });

// 静态导入无法在 mock.module 注册后加载被测模块，故使用动态导入（测试专用例外）
const {
  getBarAnnouncement,
  listPublicAnnouncements,
  getPublicAnnouncement,
  listAnnouncements,
  listAnnouncementOptions,
  getAnnouncementById,
  isAnnouncementReferenced,
  createAnnouncement,
  updateAnnouncement,
  toggleAnnouncementActive,
  deleteAnnouncement,
} = await import("./content-announcements");

/** 从 drizzle SQL 对象中提取绑定参数值（用于断言筛选条件） */
function extractSqlParams(value: unknown): unknown[] {
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (node === null) return;
    // drizzle 可能将参数作为裸字符串/布尔/数字块放入 queryChunks
    if (typeof node === "string" || typeof node === "boolean" || typeof node === "number") {
      params.push(node);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node as { queryChunks?: unknown; value?: unknown };
    if (Array.isArray(obj.queryChunks)) {
      for (const chunk of obj.queryChunks) walk(chunk);
      return;
    }
    if (
      obj.value !== undefined &&
      !Array.isArray(obj.value) &&
      ["string", "boolean", "number"].includes(typeof obj.value)
    ) {
      params.push(obj.value);
    }
  };
  walk(value);
  return params;
}

/** 取最近一次查询链中某方法的首个参数 */
function lastCallArg(method: string): unknown {
  return chainLog.findLast((entry) => entry.method === method)?.args[0];
}

const NOW = new Date("2026-08-12T00:00:00Z");

const announcementRow = {
  id: "a_123456789012345678901",
  title: "系统维护通知",
  contentType: "alert",
  content: "今晚 22:00 维护",
  alertVariant: "warning",
  isPinned: true,
  channels: ["web", "api"],
  visibleToRoles: null,
  isActive: true,
  startsAt: null,
  endsAt: null,
  createdBy: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
};

const writeInput = {
  title: "新公告",
  contentType: "alert" as const,
  content: "内容",
  alertVariant: "info" as const,
  isPinned: false,
  channels: ["web", "api"],
  visibleToRoles: null,
  isActive: true,
  startsAt: null,
  endsAt: null,
};

beforeEach(() => {
  selectMock.mockClear();
  insertMock.mockClear();
  updateMock.mockClear();
  deleteMock.mockClear();
  insertValuesMock.mockClear();
  insertReturningMock.mockClear();
  updateSetMock.mockClear();
  updateWhereMock.mockClear();
  updateReturningMock.mockClear();
  deleteWhereMock.mockClear();
  deleteReturningMock.mockClear();
  selectQueue = [];
  chainLog = [];
  insertReturningMock.mockResolvedValue([]);
  updateReturningMock.mockResolvedValue([]);
  deleteReturningMock.mockResolvedValue([]);
});

describe("getBarAnnouncement（公告条）", () => {
  it("返回首条公告且不含正文（公告条只渲染标题）", async () => {
    selectQueue = [[announcementRow]];

    const result = await getBarAnnouncement("web", null, NOW);

    expect(result).toEqual({
      id: announcementRow.id,
      title: "系统维护通知",
      contentType: "alert",
      alertVariant: "warning",
      isPinned: true,
      createdAt: NOW.toISOString(),
    });
    expect(result).not.toHaveProperty("content");
    expect(chainLog.some((entry) => entry.method === "limit")).toBe(true);
  });

  it("无可见公告时返回 null", async () => {
    selectQueue = [[]];

    await expect(getBarAnnouncement("web", null, NOW)).resolves.toBeNull();
  });
});

describe("listPublicAnnouncements（公开分页）", () => {
  it("返回 items/total/page/pageSize 且不含正文", async () => {
    selectQueue = [[announcementRow], [{ value: 7 }]];

    const result = await listPublicAnnouncements("api", ["admin"], NOW, 3, 10);

    expect(result.total).toBe(7);
    expect(result.page).toBe(3);
    expect(result.pageSize).toBe(10);
    expect(result.items[0]).not.toHaveProperty("content");
    expect(chainLog.some((entry) => entry.method === "offset")).toBe(true);
  });

  it("count 查询无返回行时 total 回退 0", async () => {
    selectQueue = [[], []];

    const result = await listPublicAnnouncements("web", null, NOW, 1, 20);

    expect(result).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
  });
});

describe("getPublicAnnouncement（详情）", () => {
  it("展示中 → 返回含正文的详情，且按 id + 消费谓词查询", async () => {
    selectQueue = [[announcementRow]];

    const result = await getPublicAnnouncement(announcementRow.id, "web", null, NOW);

    expect(result).toMatchObject({ id: announcementRow.id, content: "今晚 22:00 维护" });
    expect(extractSqlParams(lastCallArg("where"))).toContain(announcementRow.id);
  });

  it("不存在或非展示中 → null（procedure 层转 404）", async () => {
    selectQueue = [[]];

    await expect(getPublicAnnouncement("missing", "web", null, NOW)).resolves.toBeNull();
  });
});

describe("listAnnouncements（管理端分页）", () => {
  it("返回管理端列表 DTO（不含正文，含消费范围、窗口与派生状态）", async () => {
    selectQueue = [[announcementRow], [{ value: 1 }]];

    const result = await listAnnouncements({ page: 1, pageSize: 20 }, NOW);

    // 列表投影显式排除 content（避免列表读取 rich 正文大字段）
    const selection = selectMock.mock.calls.at(-2)?.[0];
    if (typeof selection !== "object" || selection === null) {
      throw new Error("列表查询未使用显式列投影");
    }
    const selectedKeys = Object.keys(selection);
    expect(selectedKeys).not.toContain("content");
    expect(selectedKeys).toEqual(
      expect.arrayContaining([
        "id",
        "title",
        "contentType",
        "alertVariant",
        "isPinned",
        "channels",
        "visibleToRoles",
        "isActive",
        "startsAt",
        "endsAt",
        "createdAt",
      ]),
    );

    expect(result).toEqual({
      items: [
        {
          id: announcementRow.id,
          title: "系统维护通知",
          contentType: "alert",
          alertVariant: "warning",
          isPinned: true,
          createdAt: NOW.toISOString(),
          channels: ["web", "api"],
          visibleToRoles: null,
          isActive: true,
          startsAt: null,
          endsAt: null,
          status: "active",
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    });
  });

  it("派生状态随展示窗口变化（未开始/已结束/已停用）", async () => {
    selectQueue = [
      [
        { ...announcementRow, startsAt: new Date("2026-09-01T00:00:00Z") },
        { ...announcementRow, endsAt: NOW },
        { ...announcementRow, isActive: false },
      ],
      [{ value: 3 }],
    ];

    const result = await listAnnouncements({ page: 1, pageSize: 20 }, NOW);

    expect(result.items.map((item) => item.status)).toEqual(["upcoming", "expired", "inactive"]);
  });

  it("search 转义 ilike 通配符，channel/contentType 进入筛选", async () => {
    selectQueue = [[], [{ value: 0 }]];

    await listAnnouncements({ page: 1, pageSize: 20, search: "100%_off", channel: "api", contentType: "rich" }, NOW);

    const params = extractSqlParams(lastCallArg("where"));
    expect(chainLog.findLast((entry) => entry.method === "from")?.args[0]).toBe(announcements);
    expect(params).toContain("%100\\%\\_off%");
    expect(params).toContain('["api"]');
    expect(params).toContain("rich");
  });

  it("无筛选条件时 where 为空（整表分页）", async () => {
    selectQueue = [[], [{ value: 0 }]];

    await listAnnouncements({ page: 1, pageSize: 20, status: "all" }, NOW);

    expect(lastCallArg("where")).toBeUndefined();
  });
});

describe("listAnnouncementOptions / getAnnouncementById", () => {
  it("下拉只返回 id/title（按创建时间倒序）", async () => {
    selectQueue = [[{ id: announcementRow.id, title: announcementRow.title }]];

    const result = await listAnnouncementOptions(NOW);

    expect(result).toEqual([{ id: announcementRow.id, title: announcementRow.title }]);
    expect(chainLog.some((entry) => entry.method === "orderBy")).toBe(true);
  });

  it("管理端按 id 读取（含非展示中），未命中返回 null", async () => {
    selectQueue = [[{ ...announcementRow, isActive: false }]];
    const hit = await getAnnouncementById(announcementRow.id, NOW);
    expect(hit?.isActive).toBe(false);
    expect(hit?.status).toBe("inactive");

    selectQueue = [[]];
    await expect(getAnnouncementById("missing", NOW)).resolves.toBeNull();
  });
});

describe("isAnnouncementReferenced（删除前置检查）", () => {
  it("被 Banner 引用（计数 > 0）→ true，且只查 banners 的 linkType/linkValue", async () => {
    selectQueue = [[{ value: 2 }]];

    await expect(isAnnouncementReferenced(announcementRow.id)).resolves.toBe(true);
    expect(chainLog.findLast((entry) => entry.method === "from")?.args[0]).toBe(banners);
    expect(extractSqlParams(lastCallArg("where"))).toContain(announcementRow.id);
  });

  it("无引用行返回（count 无值）→ false", async () => {
    selectQueue = [[]];

    await expect(isAnnouncementReferenced("unused")).resolves.toBe(false);
  });

  it("计数为 0 → false", async () => {
    selectQueue = [[{ value: 0 }]];

    await expect(isAnnouncementReferenced("unused")).resolves.toBe(false);
  });
});

describe("公告写入（create / update / toggle / delete）", () => {
  it("创建：生成 NanoID、写入全部字段并返回管理端 DTO", async () => {
    insertReturningMock.mockResolvedValue([announcementRow]);

    const result = await createAnnouncement(writeInput, "user-1", NOW);

    const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(values.createdBy).toBe("user-1");
    expect(values.title).toBe("新公告");
    expect(result.content).toBe("今晚 22:00 维护");
  });

  it("创建：未传操作人时 createdBy 落 null", async () => {
    insertReturningMock.mockResolvedValue([{ ...announcementRow, createdBy: null }]);

    await createAnnouncement(writeInput, undefined, NOW);

    const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.createdBy).toBeNull();
  });

  it("创建：插入未返回行时抛错", async () => {
    insertReturningMock.mockResolvedValue([]);

    await expect(createAnnouncement(writeInput, "user-1", NOW)).rejects.toThrow("Announcement not found");
  });

  it("更新：写入新值 + updatedAt 并按 id 定位；目标不存在抛错", async () => {
    updateReturningMock.mockResolvedValue([{ ...announcementRow, title: "改名" }]);

    const result = await updateAnnouncement(announcementRow.id, writeInput, NOW);

    const setArg = updateSetMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(result.title).toBe("改名");
    expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual([announcementRow.id]);

    updateReturningMock.mockResolvedValue([]);
    await expect(updateAnnouncement("missing", writeInput, NOW)).rejects.toThrow("Announcement not found");
  });

  it("启停：仅更新 isActive 与 updatedAt；目标不存在抛错", async () => {
    updateReturningMock.mockResolvedValue([{ ...announcementRow, isActive: false }]);

    const result = await toggleAnnouncementActive(announcementRow.id, false, NOW);

    const setArg = updateSetMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(setArg).toSorted()).toEqual(["isActive", "updatedAt"]);
    expect(result.isActive).toBe(false);

    updateReturningMock.mockResolvedValue([]);
    await expect(toggleAnnouncementActive("missing", true, NOW)).rejects.toThrow("Announcement not found");
  });

  it("删除：命中返回 true，未命中返回 false", async () => {
    deleteReturningMock.mockResolvedValue([{ id: announcementRow.id }]);
    await expect(deleteAnnouncement(announcementRow.id)).resolves.toBe(true);

    deleteReturningMock.mockResolvedValue([]);
    await expect(deleteAnnouncement("missing")).resolves.toBe(false);
  });
});
