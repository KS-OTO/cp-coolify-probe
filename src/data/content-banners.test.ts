/**
 * Banner 数据访问层测试（src/data/content-banners.ts）
 *
 * 用户故事：作为网页端/公开 API，我需要只拿到「消费范围命中且运营位启用」
 * 的 Banner（含运营位尺寸规格）；作为管理员，我需要分页列表带派生状态、
 * 启停与增删改都能定位到具体行，并在目标不存在时报错而非静默成功。
 *
 * @remarks
 * - mock.module("@/db") 与 "@/data/content-placements" 隔离 DB 与运营位查询
 * - select 链用 thenable Proxy 模拟（任意链方法可继续调用、可直接 await）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));

import { placements } from "@/db/schema/content";

// ── db mock ───────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock, delete: deleteMock },
}));

const getPlacementByIdMock = mock(async () => null);
mock.module("@/data/content-placements", () => ({ getPlacementById: getPlacementByIdMock }));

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
const { listVisibleBanners, listBanners, getBannerById, createBanner, updateBanner, deleteBanner, toggleBannerActive } =
  await import("./content-banners");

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
  const calls = chainLog.filter((entry) => entry.method === method);
  return calls.at(-1)?.args[0];
}

const NOW = new Date("2026-08-12T00:00:00Z");

const bannerRow = {
  id: "b_123456789012345678901",
  title: "春季大促",
  placementId: "pl_web_home_top",
  imageUrl: "https://cdn.example.com/a.png",
  mediaUrl: null,
  mediaType: null,
  linkType: "none",
  linkValue: null,
  linkTarget: "_self",
  channels: ["web"],
  visibleToRoles: null,
  sortOrder: 1,
  isActive: true,
  startsAt: null,
  endsAt: null,
  createdBy: "user-1",
  createdAt: NOW,
  updatedAt: NOW,
};

const placementRow = {
  id: "pl_web_home_top",
  code: "web_home_top",
  name: "placements.webHomeTop",
  description: null,
  channel: "web",
  width: 1920,
  height: 600,
  mediaModes: "image_video",
  isActive: true,
  sortOrder: 1,
  createdAt: NOW,
  updatedAt: NOW,
};

const writeInput = {
  title: "新 Banner",
  placementId: "pl_web_home_top",
  imageUrl: "https://cdn.example.com/b.png",
  mediaUrl: null,
  mediaType: null,
  linkType: "none" as const,
  linkValue: null,
  linkTarget: "_self" as const,
  channels: ["web"],
  visibleToRoles: null,
  sortOrder: 2,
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
  getPlacementByIdMock.mockClear();
  selectQueue = [];
  chainLog = [];
  insertReturningMock.mockResolvedValue([]);
  updateReturningMock.mockResolvedValue([]);
  deleteReturningMock.mockResolvedValue([]);
  getPlacementByIdMock.mockResolvedValue(null);
});

describe("listVisibleBanners（公开读取）", () => {
  it("按运营位 join 查询并返回公开 DTO（不含内部字段）", async () => {
    selectQueue = [[{ banners: bannerRow, placements: placementRow }]];

    const result = await listVisibleBanners("web", null, NOW, "pl_web_home_top");

    expect(result).toEqual([
      {
        id: bannerRow.id,
        title: "春季大促",
        imageUrl: "https://cdn.example.com/a.png",
        mediaUrl: null,
        mediaType: null,
        linkType: "none",
        linkValue: null,
        linkTarget: "_self",
        placement: { code: "web_home_top", width: 1920, height: 600, mediaModes: "image_video" },
      },
    ]);
    expect(result[0]).not.toHaveProperty("createdBy");
    expect(result[0]).not.toHaveProperty("isActive");
    const joinCall = chainLog.find((entry) => entry.method === "leftJoin");
    expect(joinCall?.args[0]).toBe(placements);
    expect(joinCall?.args[1]).toBeDefined();
    // 消费范围谓词 + 运营位谓词 + 指定运营位三者都进 WHERE
    expect(extractSqlParams(lastCallArg("where"))).toContain("pl_web_home_top");
  });

  it("运营位行缺失（join 未命中）时以安全默认值兜底", async () => {
    selectQueue = [[{ banners: bannerRow, placements: null }]];

    const result = await listVisibleBanners("web", null, NOW, "pl_web_home_top");

    // 缺运营位不得导致渲染崩溃：尺寸回退 0、媒体模式回退 image
    expect(result[0].placement).toEqual({
      code: "",
      width: 0,
      height: 0,
      mediaModes: "image",
    });
  });

  it("无可见 Banner 时返回空数组", async () => {
    selectQueue = [[]];

    await expect(listVisibleBanners("api", ["admin"], NOW, "pl_x")).resolves.toEqual([]);
  });
});

describe("listBanners（管理端分页）", () => {
  it("返回分页结果（items/total/page/pageSize）与派生状态", async () => {
    selectQueue = [[{ banners: bannerRow, placements: placementRow }], [{ value: 3 }]];

    const result = await listBanners({ page: 2, pageSize: 10 }, NOW);

    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(10);
    expect(result.total).toBe(3);
    expect(result.items[0]).toMatchObject({
      id: bannerRow.id,
      placementId: "pl_web_home_top",
      channels: ["web"],
      visibleToRoles: null,
      isActive: true,
      status: "active",
      createdAt: NOW.toISOString(),
      startsAt: null,
      endsAt: null,
    });
    expect(chainLog.some((entry) => entry.method === "limit")).toBe(true);
    expect(chainLog.some((entry) => entry.method === "offset")).toBe(true);
  });

  it("count 查询无返回行时 total 回退 0", async () => {
    selectQueue = [[], []];

    const result = await listBanners({ page: 1, pageSize: 20 }, NOW);

    expect(result.total).toBe(0);
  });

  it("派生状态随展示窗口变化（未开始/已结束/已停用）", async () => {
    const future = new Date("2026-09-01T00:00:00Z");
    selectQueue = [
      [
        { banners: { ...bannerRow, startsAt: future }, placements: placementRow },
        { banners: { ...bannerRow, endsAt: NOW }, placements: placementRow },
        { banners: { ...bannerRow, isActive: false }, placements: placementRow },
      ],
      [{ value: 3 }],
    ];

    const result = await listBanners({ page: 1, pageSize: 20 }, NOW);

    expect(result.items.map((item) => item.status)).toEqual(["upcoming", "expired", "inactive"]);
  });

  it("search 转义 ilike 通配符，channel/placementId 进入筛选", async () => {
    selectQueue = [[], [{ value: 0 }]];

    await listBanners({ page: 1, pageSize: 20, search: "50%_off", channel: "api", placementId: "pl_api" }, NOW);

    const whereArg = lastCallArg("where");
    const params = extractSqlParams(whereArg);
    // 通配符被反斜杠转义，避免 "%" 被当作「匹配任意」放大搜索范围
    expect(params).toContain("%50\\%\\_off%");
    expect(params).toContain('["api"]');
    expect(params).toContain("pl_api");
  });

  it("无筛选条件时仍按状态谓词查询（status=all → 无条件上抛）", async () => {
    selectQueue = [[], [{ value: 0 }]];

    await listBanners({ page: 1, pageSize: 20, status: "all" }, NOW);

    // status=all 无谓词时 where 收到 undefined（整表分页）
    expect(lastCallArg("where")).toBeUndefined();
  });
});

describe("getBannerById", () => {
  it("命中时返回管理端 DTO（含运营位规格）", async () => {
    selectQueue = [[{ banners: bannerRow, placements: placementRow }]];

    const result = await getBannerById(bannerRow.id, NOW);

    expect(result).toMatchObject({ id: bannerRow.id, placement: { code: "web_home_top" } });
    expect(extractSqlParams(lastCallArg("where"))).toEqual([bannerRow.id]);
  });

  it("未命中时返回 null", async () => {
    selectQueue = [[]];

    await expect(getBannerById("missing", NOW)).resolves.toBeNull();
  });
});

describe("createBanner / updateBanner", () => {
  it("创建：生成 NanoID、写入全部字段并回读运营位规格", async () => {
    insertReturningMock.mockResolvedValue([bannerRow]);
    getPlacementByIdMock.mockResolvedValue(placementRow);

    const result = await createBanner(writeInput, "user-1", NOW);

    const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(values.createdBy).toBe("user-1");
    expect(values.placementId).toBe("pl_web_home_top");
    expect(getPlacementByIdMock).toHaveBeenCalledWith("pl_web_home_top");
    expect(result.placement).toEqual({
      code: "web_home_top",
      width: 1920,
      height: 600,
      mediaModes: "image_video",
    });
  });

  it("创建：未传操作人时 createdBy 落 null（系统写入不留假作者）", async () => {
    insertReturningMock.mockResolvedValue([{ ...bannerRow, createdBy: null }]);

    await createBanner(writeInput, undefined, NOW);

    const values = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.createdBy).toBeNull();
  });

  it("创建：插入未返回行时抛错（不返回伪造 DTO）", async () => {
    insertReturningMock.mockResolvedValue([]);

    await expect(createBanner(writeInput, "user-1", NOW)).rejects.toThrow("Banner not found");
  });

  it("更新：写入新值 + updatedAt 并按 id 定位", async () => {
    updateReturningMock.mockResolvedValue([{ ...bannerRow, title: "改名" }]);
    getPlacementByIdMock.mockResolvedValue(placementRow);

    const result = await updateBanner(bannerRow.id, { ...writeInput, title: "改名" }, NOW);

    const setArg = updateSetMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(setArg.title).toBe("改名");
    expect(setArg.updatedAt).toBeInstanceOf(Date);
    expect(extractSqlParams(updateWhereMock.mock.calls[0]?.[0])).toEqual([bannerRow.id]);
    expect(result.title).toBe("改名");
  });

  it("更新：目标不存在时抛错", async () => {
    updateReturningMock.mockResolvedValue([]);

    await expect(updateBanner("missing", writeInput, NOW)).rejects.toThrow("Banner not found");
  });
});

describe("deleteBanner / toggleBannerActive", () => {
  it("删除命中返回 true，未命中返回 false", async () => {
    deleteReturningMock.mockResolvedValue([{ id: bannerRow.id }]);
    await expect(deleteBanner(bannerRow.id)).resolves.toBe(true);

    deleteReturningMock.mockResolvedValue([]);
    await expect(deleteBanner("missing")).resolves.toBe(false);
  });

  it("启停：仅更新 isActive 与 updatedAt，并回读运营位规格", async () => {
    updateReturningMock.mockResolvedValue([{ ...bannerRow, isActive: false }]);
    getPlacementByIdMock.mockResolvedValue(placementRow);

    const result = await toggleBannerActive(bannerRow.id, false, NOW);

    const setArg = updateSetMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.keys(setArg).toSorted()).toEqual(["isActive", "updatedAt"]);
    expect(setArg.isActive).toBe(false);
    expect(result.isActive).toBe(false);
  });

  it("启停：目标不存在时抛错（Action 层转 INTERNAL_ERROR）", async () => {
    updateReturningMock.mockResolvedValue([]);

    await expect(toggleBannerActive("missing", true, NOW)).rejects.toThrow("Banner not found");
  });

  it("运营位查询返回 null 时 DTO 用默认规格（Banner 已删或外键脏数据）", async () => {
    updateReturningMock.mockResolvedValue([bannerRow]);
    getPlacementByIdMock.mockResolvedValue(null);

    const result = await toggleBannerActive(bannerRow.id, true, NOW);

    expect(result.placement).toEqual({ code: "", width: 0, height: 0, mediaModes: "image" });
  });
});
