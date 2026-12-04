/**
 * Content oRPC Procedure 测试（S4 接缝，需求文档 §4.3）。
 *
 * - 公开端点：匿名可调（IP 限流中间件）；仅 api 渠道运营位；DTO 脱敏；
 *   rich 正文读时再净化
 * - Admin 端点：匿名 401 / 非 admin 403；PATCH 更新审计 operationType=UPDATE
 * - 删除引用 CONFLICT
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── 依赖 mock ──────────────────────────────────────

const mockGetSession = mock(async () => ({ user: null }));
// W7：authenticateSession 以 returnHeaders:true 调用 getSession——适配层保持
// mockGetSession 的 payload 直返测试契约
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};

mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockWrappedGetSession } },
}));

const mockGetProfile = mock(async () => null);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
  forceLogoutUser: mock(async () => 0),
  listUserSessionsForAdmin: mock(async () => []),
}));

// OCR-M1（merge 适配）：hasPermission 现查库校验内置角色 enabled——测试 mock 权限判定
// （admin 恒过，其余角色按用例 mock）
const mockHasPermission = mock(async (role: string) => role === "admin");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));

const mockListVisibleBanners = mock(async () => []);
const mockGetPlacementByCode = mock(async () => null);
const mockGetPlacementById = mock(async () => null);
const mockGetBannerById = mock(async () => null);
const mockGetAnnouncementById = mock(async () => null);
const mockListPublicAnnouncements = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockGetPublicAnnouncement = mock(async () => null);
const mockListBanners = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockCreateBanner = mock(async () => ({}));
const mockUpdateBanner = mock(async () => ({}));
const mockDeleteBanner = mock(async () => true);
const mockListAnnouncements = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockCreateAnnouncement = mock(async () => ({}));
const mockUpdateAnnouncement = mock(async () => ({}));
const mockDeleteAnnouncement = mock(async () => true);
const mockIsAnnouncementReferenced = mock(async () => false);
const mockListPlacements = mock(async () => []);
mock.module("@/data/content", () => ({
  listVisibleBanners: mockListVisibleBanners,
  getPlacementByCode: mockGetPlacementByCode,
  getPlacementById: mockGetPlacementById,
  getBannerById: mockGetBannerById,
  getAnnouncementById: mockGetAnnouncementById,
  listPublicAnnouncements: mockListPublicAnnouncements,
  getPublicAnnouncement: mockGetPublicAnnouncement,
  listBanners: mockListBanners,
  createBanner: mockCreateBanner,
  updateBanner: mockUpdateBanner,
  deleteBanner: mockDeleteBanner,
  listAnnouncements: mockListAnnouncements,
  createAnnouncement: mockCreateAnnouncement,
  updateAnnouncement: mockUpdateAnnouncement,
  deleteAnnouncement: mockDeleteAnnouncement,
  isAnnouncementReferenced: mockIsAnnouncementReferenced,
  listPlacements: mockListPlacements,
}));

const mockInsertOperationLog = mock(async () => {});
const mockRecordAuditEvent = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
  recordAuditEvent: mockRecordAuditEvent,
}));

const mockSanitize = mock((html: string) => html);
mock.module("@/lib/sanitize", () => ({ sanitizeRichHtml: mockSanitize }));

const { call } = await import("@orpc/server");
const { content } = await import("./content");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-08-12T00:00:00.000Z";

/** 库中现有 Banner（PATCH 合并基线） */
const existingBanner = {
  id: "b1",
  title: "现有标题",
  imageUrl: "https://cdn.example.com/a.png",
  mediaUrl: null,
  mediaType: null,
  linkType: "none",
  linkValue: null,
  linkTarget: "_self",
  placement: { code: "app_home_banner", width: 750, height: 350, mediaModes: "image_video" },
  placementId: "pl_app_home_banner",
  channels: ["api"],
  visibleToRoles: null,
  sortOrder: 0,
  isActive: true,
  startsAt: null,
  endsAt: null,
  status: "active" as const,
  createdAt: isoDate,
};

const apiPlacement = {
  id: "pl_app_home_banner",
  code: "app_home_banner",
  name: "placements.appHomeBanner",
  description: null,
  channel: "api",
  width: 750,
  height: 350,
  mediaModes: "image_video",
  isActive: true,
  sortOrder: 2,
};

const publicBanner = {
  id: "b1",
  title: "APP 活动",
  imageUrl: "https://cdn.example.com/a.png",
  mediaUrl: null,
  mediaType: null,
  linkType: "none",
  linkValue: null,
  linkTarget: "_self",
  placement: { code: "app_home_banner", width: 750, height: 350, mediaModes: "image_video" },
};

const publicAnnouncement = {
  id: "a1",
  title: "公告",
  contentType: "rich" as const,
  content: "<p>正文</p>",
  alertVariant: null,
  isPinned: false,
  createdAt: isoDate,
};

/** 库中现有公告（announcements.admin.update PATCH 合并基线） */
const existingAnnouncement = {
  id: "a1",
  title: "现有公告",
  contentType: "alert" as const,
  content: "维护通知",
  alertVariant: "info" as const,
  isPinned: false,
  channels: ["web", "api"],
  visibleToRoles: null,
  isActive: true,
  startsAt: null,
  endsAt: null,
  status: "active" as const,
  createdAt: isoDate,
};

function sessionUser(role: string) {
  return { id: "u1", email: "alice@example.com", name: "Alice", role };
}

function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? sessionUser(role) : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

function callProc(proc: unknown, input: unknown, role: string | null, path: string[]) {
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path,
  });
}

/** 设置会话与实时 profile（requirePermission 依赖） */
function asRole(role: string) {
  mockGetSession.mockResolvedValue({ user: sessionUser(role) });
  mockGetProfile.mockResolvedValue({ id: "u1", role });
}

beforeEach(() => {
  mockHasPermission.mockImplementation(async (role: string) => role === "admin");
  for (const m of [
    mockGetSession,
    mockGetProfile,
    mockListVisibleBanners,
    mockGetPlacementByCode,
    mockGetPlacementById,
    mockGetBannerById,
    mockGetAnnouncementById,
    mockListPublicAnnouncements,
    mockGetPublicAnnouncement,
    mockListBanners,
    mockCreateBanner,
    mockUpdateBanner,
    mockDeleteBanner,
    mockListAnnouncements,
    mockCreateAnnouncement,
    mockUpdateAnnouncement,
    mockDeleteAnnouncement,
    mockIsAnnouncementReferenced,
    mockListPlacements,
    mockRecordAuditEvent,
    mockSanitize,
  ]) {
    m.mock.calls.length = 0;
  }
  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListVisibleBanners.mockResolvedValue([]);
  mockGetPlacementByCode.mockResolvedValue(null);
  mockGetPlacementById.mockResolvedValue(null);
  mockGetBannerById.mockResolvedValue(null);
  mockGetAnnouncementById.mockResolvedValue(null);
  mockListPublicAnnouncements.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockGetPublicAnnouncement.mockResolvedValue(null);
  mockListBanners.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockCreateBanner.mockResolvedValue({});
  mockUpdateBanner.mockResolvedValue({});
  mockDeleteBanner.mockResolvedValue(true);
  mockListAnnouncements.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockCreateAnnouncement.mockResolvedValue({});
  mockUpdateAnnouncement.mockResolvedValue({});
  mockDeleteAnnouncement.mockResolvedValue(true);
  mockIsAnnouncementReferenced.mockResolvedValue(false);
  mockListPlacements.mockResolvedValue([]);
  mockRecordAuditEvent.mockResolvedValue(undefined);
  mockSanitize.mockImplementation((html: string) => html);
});

describe("公开端点（S4-01~04）", () => {
  it("banners.list：匿名可调，仅 api 渠道运营位（web 位 → 404）", async () => {
    mockGetPlacementByCode.mockResolvedValue(apiPlacement);
    mockListVisibleBanners.mockResolvedValue([publicBanner]);
    const out = await callProc(content.banners.list, { placement: "app_home_banner" }, null, ["banners", "list"]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: "b1", placement: { code: "app_home_banner" } });
    expect(out[0]).not.toHaveProperty("isActive");
    expect(out[0]).not.toHaveProperty("visibleToRoles");
  });

  it("banners.list：运营位不存在或 web 渠道 → 404", async () => {
    await expect(
      callProc(content.banners.list, { placement: "missing" }, null, ["banners", "list"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    mockGetPlacementByCode.mockResolvedValue({
      ...apiPlacement,
      code: "web_home_top",
      channel: "web",
    });
    await expect(
      callProc(content.banners.list, { placement: "web_home_top" }, null, ["banners", "list"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("announcements.list：匿名分页读取", async () => {
    mockListPublicAnnouncements.mockResolvedValue({
      items: [{ ...publicAnnouncement, contentType: "alert" }],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    const out = await callProc(content.announcements.list, { page: 1 }, null, ["announcements", "list"]);
    expect(out.total).toBe(1);
    expect(out.items[0]).not.toHaveProperty("content");
  });

  it("announcements.detail：不存在 → 404；rich 正文读时再净化", async () => {
    await expect(
      callProc(content.announcements.detail, { id: "missing" }, null, ["announcements", "detail"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    mockGetPublicAnnouncement.mockResolvedValue(publicAnnouncement);
    const out = await callProc(content.announcements.detail, { id: "a1" }, null, ["announcements", "detail"]);
    expect(out.content).toBe("<p>正文</p>");
    expect(mockSanitize).toHaveBeenCalledWith("<p>正文</p>");
  });
});

describe("Admin 端点鉴权（S4-05）", () => {
  it("匿名 → 401；user 角色 → 403", async () => {
    await expect(
      callProc(content.banners.admin.list, { page: 1 }, null, ["banners", "admin", "list"]),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    asRole("user");
    await expect(
      callProc(content.banners.admin.list, { page: 1 }, "user", ["banners", "admin", "list"]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("admin → 200", async () => {
    asRole("admin");
    const out = await callProc(content.banners.admin.list, { page: 1 }, "admin", ["banners", "admin", "list"]);
    expect(out).toMatchObject({ items: [], total: 0 });
  });
});

describe("announcements.admin.get（#122 编辑回填）", () => {
  it("admin 拉取含正文的公告详情", async () => {
    asRole("admin");
    mockGetAnnouncementById.mockResolvedValue(existingAnnouncement);
    const out = await callProc(content.announcements.admin.get, { id: "a1" }, "admin", [
      "announcements",
      "admin",
      "get",
    ]);
    expect(out).toMatchObject({ id: "a1", content: "维护通知" });
  });

  it("不存在 → 404 模糊", async () => {
    asRole("admin");
    mockGetAnnouncementById.mockResolvedValue(null);
    await expect(
      callProc(content.announcements.admin.get, { id: "missing" }, "admin", ["announcements", "admin", "get"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("user → 403（content.manage 守卫）", async () => {
    asRole("user");
    await expect(
      callProc(content.announcements.admin.get, { id: "a1" }, "user", ["announcements", "admin", "get"]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("Admin 写操作（S4-05 审计 + 校验）", () => {
  it("banners.admin.update：PATCH 审计 operationType=UPDATE，targetResource=banners", async () => {
    asRole("admin");
    mockGetPlacementById.mockResolvedValue(apiPlacement);
    mockGetBannerById.mockResolvedValue(existingBanner);
    mockUpdateBanner.mockResolvedValue({
      id: "b1",
      title: "t",
      imageUrl: "https://cdn.example.com/a.png",
      mediaUrl: null,
      mediaType: null,
      linkType: "none",
      linkValue: null,
      linkTarget: "_self",
      placement: { code: "app_home_banner", width: 750, height: 350, mediaModes: "image_video" },
      placementId: "pl_app_home_banner",
      channels: ["api"],
      visibleToRoles: null,
      sortOrder: 0,
      isActive: true,
      startsAt: null,
      endsAt: null,
      status: "active",
      createdAt: isoDate,
    });
    await callProc(
      content.banners.admin.update,
      {
        id: "b1",
        title: "t",
        placementId: "pl_app_home_banner",
        imageUrl: "https://cdn.example.com/a.png",
        linkType: "none",
        channels: ["api"],
      },
      "admin",
      ["banners", "admin", "update"],
    );
    const audit = mockRecordAuditEvent.mock.calls.at(-1)?.[0] as {
      action: string;
      resource: string;
    };
    expect(audit.action).toBe("banners.update");
    expect(audit.resource).toBe("banners");
  });

  it("单次写操作恰好写入 1 条审计（#128 回归：路由嵌套不得重复应用中间件）", async () => {
    asRole("admin");
    mockGetPlacementById.mockResolvedValue(apiPlacement);
    mockGetBannerById.mockResolvedValue(existingBanner);
    mockUpdateBanner.mockResolvedValue({
      ...existingBanner,
      isActive: false,
    });
    await callProc(content.banners.admin.update, { id: "b1", isActive: false }, "admin", [
      "banners",
      "admin",
      "update",
    ]);
    expect(mockUpdateBanner).toHaveBeenCalledTimes(1);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("banners.admin.update：PATCH 部分更新合并语义（OCR medium：只传 isActive=false 不重置其他字段）", async () => {
    asRole("admin");
    mockGetPlacementById.mockResolvedValue(apiPlacement);
    mockGetBannerById.mockResolvedValue({ ...existingBanner, title: "现有标题", isActive: true });
    mockUpdateBanner.mockResolvedValue({ ...existingBanner, title: "现有标题", isActive: false });
    await callProc(content.banners.admin.update, { id: "b1", isActive: false }, "admin", [
      "banners",
      "admin",
      "update",
    ]);
    const writeArg = mockUpdateBanner.mock.calls.at(-1)?.[1] as {
      title: string;
      isActive: boolean;
      linkType: string;
      imageUrl: string;
    };
    expect(writeArg.isActive).toBe(false);
    expect(writeArg.title).toBe("现有标题");
    expect(writeArg.linkType).toBe("none");
    expect(writeArg.imageUrl).toBe("https://cdn.example.com/a.png");
  });

  it("banners.admin.update：不存在 → 404（合并前置查库）", async () => {
    asRole("admin");
    await expect(
      callProc(content.banners.admin.update, { id: "missing", isActive: false }, "admin", [
        "banners",
        "admin",
        "update",
      ]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("banners.admin.create：运营位渠道校验失败 → VALIDATION_ERROR", async () => {
    asRole("admin");
    mockGetPlacementById.mockResolvedValue({
      ...apiPlacement,
      channel: "api",
    });
    await expect(
      callProc(
        content.banners.admin.create,
        {
          title: "t",
          placementId: "pl_app_home_banner",
          imageUrl: "https://cdn.example.com/a.png",
          linkType: "none",
          channels: ["web"],
        },
        "admin",
        ["banners", "admin", "create"],
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("announcements.admin.delete：被引用 → CONFLICT", async () => {
    asRole("admin");
    mockIsAnnouncementReferenced.mockResolvedValue(true);
    await expect(
      callProc(content.announcements.admin.delete, { id: "a1" }, "admin", ["announcements", "admin", "delete"]),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("announcements.admin.create：rich 正文 sanitize 后入库", async () => {
    asRole("admin");
    mockCreateAnnouncement.mockResolvedValue({
      id: "a1",
      title: "x",
      contentType: "rich",
      content: "<p>hi</p>",
      alertVariant: null,
      isPinned: false,
      createdAt: isoDate,
      channels: ["web", "api"],
      visibleToRoles: null,
      isActive: true,
      startsAt: null,
      endsAt: null,
      status: "active",
    });
    await callProc(
      content.announcements.admin.create,
      {
        title: "x",
        contentType: "rich",
        content: "<p>hi</p><script>x()</script>",
      },
      "admin",
      ["announcements", "admin", "create"],
    );
    expect(mockSanitize).toHaveBeenCalledWith("<p>hi</p><script>x()</script>");
  });

  it("announcements.admin.create：rich 正文 sanitize 后为空 → VALIDATION_ERROR 正文内容无效", async () => {
    asRole("admin");
    mockSanitize.mockReturnValue("");
    await expect(
      callProc(
        content.announcements.admin.create,
        { title: "x", contentType: "rich", content: "<script>alert(1)</script>" },
        "admin",
        ["announcements", "admin", "create"],
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: "正文内容无效" });
  });

  it("banners.admin.create：校验通过 → 入库并返回创建结果", async () => {
    asRole("admin");
    mockGetPlacementById.mockResolvedValue(apiPlacement);
    mockCreateBanner.mockResolvedValue({
      id: "b1",
      title: "新 Banner",
      imageUrl: "https://cdn.example.com/a.png",
      mediaUrl: null,
      mediaType: null,
      linkType: "none",
      linkValue: null,
      linkTarget: "_self",
      placement: { code: "app_home_banner", width: 750, height: 350, mediaModes: "image_video" },
      placementId: "pl_app_home_banner",
      channels: ["api"],
      visibleToRoles: null,
      sortOrder: 0,
      isActive: true,
      startsAt: null,
      endsAt: null,
      status: "active",
      createdAt: isoDate,
    });
    const out = await callProc(
      content.banners.admin.create,
      {
        title: "新 Banner",
        placementId: "pl_app_home_banner",
        imageUrl: "https://cdn.example.com/a.png",
        linkType: "none",
        channels: ["api"],
      },
      "admin",
      ["banners", "admin", "create"],
    );
    expect(out.title).toBe("新 Banner");
    expect(mockCreateBanner).toHaveBeenCalled();
  });

  it("banners.admin.update：合并结果非法（mediaUrl 与 mediaType 不同存）→ VALIDATION_ERROR", async () => {
    asRole("admin");
    mockGetBannerById.mockResolvedValue({
      ...existingBanner,
      mediaUrl: "https://cdn.example.com/v.mp4",
      mediaType: null,
    });
    await expect(
      callProc(content.banners.admin.update, { id: "b1", isActive: false }, "admin", ["banners", "admin", "update"]),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("banners.admin.update：合并后运营位一致性校验失败 → VALIDATION_ERROR", async () => {
    asRole("admin");
    mockGetBannerById.mockResolvedValue(existingBanner);
    // 默认 getPlacementById 返回 null → validateBannerWrite 报运营位不存在
    await expect(
      callProc(content.banners.admin.update, { id: "b1", isActive: false }, "admin", ["banners", "admin", "update"]),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("banners.admin.delete：成功 → 204 无返回体并审计 DELETE", async () => {
    asRole("admin");
    const out = await callProc(content.banners.admin.delete, { id: "b1" }, "admin", ["banners", "admin", "delete"]);
    expect(out).toBeUndefined();
    expect(mockDeleteBanner).toHaveBeenCalledWith("b1");
    const audit = mockRecordAuditEvent.mock.calls.at(-1)?.[0] as {
      action: string;
    };
    expect(audit.action).toBe("banners.delete");
  });

  it("banners.admin.delete：不存在 → 404", async () => {
    asRole("admin");
    mockDeleteBanner.mockResolvedValue(false);
    await expect(
      callProc(content.banners.admin.delete, { id: "missing" }, "admin", ["banners", "admin", "delete"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("announcements.admin.list：admin 分页读取", async () => {
    asRole("admin");
    mockListAnnouncements.mockResolvedValue({
      items: [existingAnnouncement],
      total: 1,
      page: 1,
      pageSize: 20,
    });
    const out = await callProc(content.announcements.admin.list, { page: 1 }, "admin", [
      "announcements",
      "admin",
      "list",
    ]);
    expect(out.total).toBe(1);
    expect(mockListAnnouncements).toHaveBeenCalled();
  });

  it("announcements.admin.update：PATCH 合并缺省保留现有，审计 UPDATE", async () => {
    asRole("admin");
    mockGetAnnouncementById.mockResolvedValue(existingAnnouncement);
    mockUpdateAnnouncement.mockResolvedValue({ ...existingAnnouncement, title: "新标题" });
    const out = await callProc(content.announcements.admin.update, { id: "a1", title: "新标题" }, "admin", [
      "announcements",
      "admin",
      "update",
    ]);
    expect(out.title).toBe("新标题");
    const writeArg = mockUpdateAnnouncement.mock.calls.at(-1)?.[1] as {
      title: string;
      content: string;
      alertVariant: string;
    };
    expect(writeArg.title).toBe("新标题");
    expect(writeArg.content).toBe("维护通知");
    expect(writeArg.alertVariant).toBe("info");
    const audit = mockRecordAuditEvent.mock.calls.at(-1)?.[0] as {
      action: string;
    };
    expect(audit.action).toBe("announcements.update");
  });

  it("announcements.admin.update：不存在 → 404", async () => {
    asRole("admin");
    mockGetAnnouncementById.mockResolvedValue(null);
    await expect(
      callProc(content.announcements.admin.update, { id: "ghost", title: "x" }, "admin", [
        "announcements",
        "admin",
        "update",
      ]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("announcements.admin.update：合并结果非法（rich 带变体）→ VALIDATION_ERROR", async () => {
    asRole("admin");
    mockGetAnnouncementById.mockResolvedValue({
      ...existingAnnouncement,
      contentType: "rich",
      alertVariant: "info",
    });
    await expect(
      callProc(content.announcements.admin.update, { id: "a1", title: "x" }, "admin", [
        "announcements",
        "admin",
        "update",
      ]),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("announcements.admin.update：rich 正文 sanitize 后为空 → VALIDATION_ERROR 正文内容无效", async () => {
    asRole("admin");
    mockGetAnnouncementById.mockResolvedValue({
      ...existingAnnouncement,
      contentType: "rich",
      content: "<p>hi</p>",
      alertVariant: null,
    });
    mockSanitize.mockReturnValue("");
    await expect(
      callProc(content.announcements.admin.update, { id: "a1", title: "x" }, "admin", [
        "announcements",
        "admin",
        "update",
      ]),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: "正文内容无效" });
  });

  it("announcements.admin.delete：未引用 → 204 无返回体并审计 DELETE", async () => {
    asRole("admin");
    const out = await callProc(content.announcements.admin.delete, { id: "a1" }, "admin", [
      "announcements",
      "admin",
      "delete",
    ]);
    expect(out).toBeUndefined();
    const audit = mockRecordAuditEvent.mock.calls.at(-1)?.[0] as {
      action: string;
    };
    expect(audit.action).toBe("announcements.delete");
  });

  it("announcements.admin.delete：不存在 → 404", async () => {
    asRole("admin");
    mockDeleteAnnouncement.mockResolvedValue(false);
    await expect(
      callProc(content.announcements.admin.delete, { id: "ghost" }, "admin", ["announcements", "admin", "delete"]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("placements 只读（S4 Admin）", () => {
  it("placements.list：admin 可读，匿名 401", async () => {
    asRole("admin");
    mockListPlacements.mockResolvedValue([apiPlacement]);
    const out = await callProc(content.placements.list, undefined, "admin", ["placements", "list"]);
    expect(out).toHaveLength(1);
    mockGetSession.mockResolvedValue({ user: null });
    mockGetProfile.mockResolvedValue(null);
    await expect(callProc(content.placements.list, undefined, null, ["placements", "list"])).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
