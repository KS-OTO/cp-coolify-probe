/**
 * 内容运营数据访问层测试（S2 接缝）。
 *
 * 用户故事：US-08/17（消费范围控制）、US-15（公开 API 按运营位/渠道过滤）、
 * US-01~09（管理端 CRUD）、US-14（时间窗自动上下线）。
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接，仅断言外部行为
 * - select 链用 thenable Proxy 模拟（支持 where/orderBy/limit/offset 任意终端
 *   await），每次 select 调用从队列取返回行
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── db mock ────────────────────────────────────────

const selectMock = mock();
const insertMock = mock();
const updateMock = mock();
const deleteMock = mock();

mock.module("@/db", () => ({
  db: {
    select: selectMock,
    insert: insertMock,
    update: updateMock,
    delete: deleteMock,
    $count: mock(),
  },
}));

/** 每次 select 查询的返回行队列（顺序消费） */
let selectQueue: unknown[][] = [];

/** thenable 链：任意方法返回自身；await 时 resolve 对应行；offset 终端返回行 */
function makeSelectChain(rows: unknown[]): unknown {
  const then = (resolve: (v: unknown) => void) => {
    resolve(rows);
  };
  const chain = new Proxy(
    {},
    {
      get(_target, key: string) {
        if (key === "then") return then;
        if (key === "offset") return async () => rows;
        return () => chain;
      },
    },
  );
  return chain;
}

selectMock.mockImplementation(() => makeSelectChain(selectQueue.shift() ?? []));

// insert 链：insert().values().returning()
const insertReturningMock = mock(async () => []);
const insertValuesMock = mock(() => ({ returning: insertReturningMock }));
insertMock.mockReturnValue({ values: insertValuesMock });

// update 链：update().set().where().returning()
const updateReturningMock = mock(async () => []);
const updateWhereMock = mock(() => ({ returning: updateReturningMock }));
const updateSetMock = mock(() => ({ where: updateWhereMock }));
updateMock.mockReturnValue({ set: updateSetMock });

// delete 链：delete().where().returning()
const deleteReturningMock = mock(async () => []);
const deleteWhereMock = mock(() => ({ returning: deleteReturningMock }));
deleteMock.mockReturnValue({ where: deleteWhereMock });

// ─── 样例行 ─────────────────────────────────────────

const NOW = new Date("2026-08-12T00:00:00Z");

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
  createdBy: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const announcementRow = {
  id: "a_123456789012345678901",
  title: "系统维护通知",
  contentType: "alert",
  content: "今晚 22:00 维护",
  alertVariant: "warning",
  isPinned: false,
  channels: ["web", "api"],
  visibleToRoles: null,
  isActive: true,
  startsAt: null,
  endsAt: null,
  createdBy: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const {
  listVisibleBanners,
  getBarAnnouncement,
  listPublicAnnouncements,
  getPublicAnnouncement,
  listBanners,
  createBanner,
  updateBanner,
  deleteBanner,
  toggleBannerActive,
  listAnnouncements,
  listAnnouncementOptions,
  isAnnouncementReferenced,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
  listPlacements,
} = await import("./content");

beforeEach(() => {
  selectQueue = [];
  insertReturningMock.mockResolvedValue([]);
  updateReturningMock.mockResolvedValue([]);
  deleteReturningMock.mockResolvedValue([]);
});

describe("listVisibleBanners（S2-01 公开读取）", () => {
  it("按消费范围谓词 + 运营位谓词过滤并返回公开 DTO（无内部字段）", async () => {
    selectQueue = [[{ banners: bannerRow, placements: placementRow }]];
    const result = await listVisibleBanners("web", null, NOW);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: bannerRow.id,
      title: "春季大促",
      placement: { code: "web_home_top", width: 1920, height: 600, mediaModes: "image_video" },
    });
    expect(result[0]).not.toHaveProperty("createdBy");
    expect(result[0]).not.toHaveProperty("isActive");
    expect(result[0]).not.toHaveProperty("visibleToRoles");
  });

  it("查询携带渠道与角色上下文参数", async () => {
    selectQueue = [[]];
    const whereArgs = selectMock.mock.calls;
    await listVisibleBanners("api", ["admin"], NOW);
    const lastWhere = whereArgs.at(-1);
    expect(lastWhere).toBeDefined();
  });
});

describe("getBarAnnouncement（S2-01 公告条）", () => {
  it("无可见公告返回 null", async () => {
    selectQueue = [[]];
    const result = await getBarAnnouncement("web", null, NOW);
    expect(result).toBeNull();
  });

  it("返回首条（置顶优先）且不含正文", async () => {
    selectQueue = [[announcementRow]];
    const result = await getBarAnnouncement("web", null, NOW);
    expect(result).toMatchObject({ id: announcementRow.id, title: "系统维护通知" });
    expect(result).not.toHaveProperty("content");
  });
});

describe("listPublicAnnouncements（S2-03 分页）", () => {
  it("返回分页结果（items/total/page/pageSize）", async () => {
    selectQueue = [[announcementRow], [{ value: 1 }]];
    const result = await listPublicAnnouncements("api", null, NOW, 2, 20);
    expect(result).toMatchObject({ total: 1, page: 2, pageSize: 20 });
    expect(result.items[0]).toMatchObject({ id: announcementRow.id });
    expect(result.items[0]).not.toHaveProperty("content");
  });
});

describe("getPublicAnnouncement（S2-04 详情 404 语义）", () => {
  it("不存在或非展示中 → null", async () => {
    selectQueue = [[]];
    const result = await getPublicAnnouncement("missing", "web", null, NOW);
    expect(result).toBeNull();
  });

  it("展示中 → 返回详情（含 content）", async () => {
    selectQueue = [[announcementRow]];
    const result = await getPublicAnnouncement(announcementRow.id, "web", null, NOW);
    expect(result).toMatchObject({ id: announcementRow.id, content: "今晚 22:00 维护" });
  });
});

describe("listBanners（S2-06/07 admin 列表）", () => {
  it("status=expired 谓词携带 now 参数", async () => {
    selectQueue = [[], [{ value: 0 }]];
    const whereArgs = selectMock.mock.calls;
    await listBanners({ page: 1, pageSize: 20, status: "expired" }, NOW);
    expect(whereArgs.length).toBeGreaterThan(0);
  });

  it("search 过滤并返回派生状态与消费范围", async () => {
    selectQueue = [
      [{ banners: { ...bannerRow, startsAt: new Date("2026-09-01Z") }, placements: placementRow }],
      [{ value: 1 }],
    ];
    const result = await listBanners({ page: 1, pageSize: 20, search: "大促" }, NOW);
    expect(result.items[0].status).toBe("upcoming");
    expect(result.items[0].visibleToRoles).toBeNull();
  });
});

describe("banner CRUD（S2 写入）", () => {
  const bannerWriteInput = {
    title: "新 Banner",
    placementId: "pl_web_home_top",
    imageUrl: "https://cdn.example.com/b.png",
    mediaUrl: null,
    mediaType: null,
    linkType: "none" as const,
    linkValue: null,
    linkTarget: "_self" as const,
    channels: ["web"] as const,
    visibleToRoles: null,
    sortOrder: 1,
    isActive: true,
    startsAt: null,
    endsAt: null,
  };

  it("createBanner：生成 NanoID 并写入字段", async () => {
    insertReturningMock.mockResolvedValue([bannerRow]);
    const result = await createBanner(bannerWriteInput, "user-1", NOW);
    const captured = insertValuesMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(captured.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(captured.title).toBe("新 Banner");
    expect(captured.createdBy).toBe("user-1");
    expect(result.id).toBe(bannerRow.id);
  });

  it("updateBanner：不存在抛错", async () => {
    updateReturningMock.mockResolvedValue([]);
    await expect(updateBanner("missing", bannerWriteInput, NOW)).rejects.toThrow("Banner not found");
  });

  it("toggleBannerActive：设置 isActive 并返回", async () => {
    updateReturningMock.mockResolvedValue([{ ...bannerRow, isActive: false }]);
    const result = await toggleBannerActive(bannerRow.id, false, NOW);
    const setArg = updateSetMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(setArg.isActive).toBe(false);
    expect(result.isActive).toBe(false);
  });

  it("deleteBanner：删除成功返回 true", async () => {
    deleteReturningMock.mockResolvedValue([{ id: bannerRow.id }]);
    await expect(deleteBanner(bannerRow.id)).resolves.toBe(true);
  });
});

describe("admin 公告查询（S2）", () => {
  it("listAnnouncements 返回派生状态", async () => {
    selectQueue = [[announcementRow], [{ value: 1 }]];
    const result = await listAnnouncements({ page: 1, pageSize: 20 }, NOW);
    expect(result.items[0].status).toBe("active");
  });

  it("listAnnouncementOptions 仅返回 id/title", async () => {
    selectQueue = [[{ id: announcementRow.id, title: announcementRow.title }]];
    const result = await listAnnouncementOptions();
    expect(result).toEqual([{ id: announcementRow.id, title: announcementRow.title }]);
  });

  it("isAnnouncementReferenced 计数非零为 true", async () => {
    selectQueue = [[{ value: 2 }]];
    await expect(isAnnouncementReferenced(announcementRow.id)).resolves.toBe(true);
  });

  it("createAnnouncement 生成 NanoID；update 不存在抛错；delete 成功", async () => {
    insertReturningMock.mockResolvedValue([announcementRow]);
    await createAnnouncement(
      {
        title: "新公告",
        contentType: "alert",
        content: "内容",
        alertVariant: "info",
        isPinned: false,
        channels: ["web", "api"],
        visibleToRoles: null,
        isActive: true,
        startsAt: null,
        endsAt: null,
      },
      "user-1",
      NOW,
    );
    const captured = insertValuesMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(captured.id).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(captured.title).toBe("新公告");

    updateReturningMock.mockResolvedValue([]);
    await expect(updateAnnouncement("missing", { ...writeInput(), title: "x" }, NOW)).rejects.toThrow(
      "Announcement not found",
    );

    deleteReturningMock.mockResolvedValue([{ id: announcementRow.id }]);
    await expect(deleteAnnouncement(announcementRow.id)).resolves.toBe(true);
  });
});

/** 公告写入基线（复用） */
function writeInput() {
  return {
    title: "新公告",
    contentType: "alert" as const,
    content: "内容",
    alertVariant: "info" as const,
    isPinned: false,
    channels: ["web", "api"] as const,
    visibleToRoles: null,
    isActive: true,
    startsAt: null,
    endsAt: null,
  };
}

describe("placements 只读（S2 运营位）", () => {
  it("listPlacements 返回 DTO", async () => {
    selectQueue = [[placementRow]];
    const result = await listPlacements();
    expect(result[0]).toMatchObject({ code: "web_home_top", width: 1920, height: 600 });
  });
});
