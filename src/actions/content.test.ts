/**
 * 管理员内容运营 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：actions 全部经 serverClient（真中间件链：authMiddleware →
 * auditWriteMiddleware → requirePermission → procedure handler）执行，
 * 业务逻辑单源于 src/server/procedures/content.ts；本测试只验证：
 * - 鉴权/权限错误映射（UNAUTHORIZED/FORBIDDEN）
 * - 契约/同源校验错误映射（VALIDATION_ERROR / BAD_REQUEST）
 * - 入参形状映射（旧签名 id + 全量表单 → 契约 PATCH { id, ...fields }）与结果包装
 * - keep-internal adminListAnnouncementOptions 既有行为不回归
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only
mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetSession = mock(async () => ({ user: null }));
// authMiddleware 以 returnHeaders:true 调用 getSession——适配层保持 payload 直返
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input?.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};
const mockPasswordHash = mock(async () => "mocked-salt:mocked-hash");
mock.module("@/lib/auth", () => ({
  auth: {
    api: { getSession: mockWrappedGetSession },
    $context: Promise.resolve({ password: { hash: mockPasswordHash } }),
  },
}));

const mockHasPermission = mock(async () => true);
// roles 等 procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

const mockRequireAdmin = mock(async () => null);
mock.module("@/lib/auth/guards", () => ({ requireAdmin: mockRequireAdmin }));

// rich 正文 sanitize 在薄壳测试中替换为恒等（procedure 读路径 sanitize 行为
// 由 procedures 测试覆盖；此处只验证入参透传与错误映射）
const mockSanitize = mock((html: string) => html);
mock.module("@/lib/sanitize", () => ({ sanitizeRichHtml: mockSanitize }));

const mockListBanners = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockListAnnouncements = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockGetBannerById = mock(async () => null);
const mockGetAnnouncementById = mock(async () => null);
const mockGetPlacementByCode = mock(async () => null);
const mockGetPlacementById = mock(async () => null);
const mockListVisibleBanners = mock(async () => []);
const mockListPublicAnnouncements = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockGetPublicAnnouncement = mock(async () => null);
const mockCreateBanner = mock(async () => ({}));
const mockUpdateBanner = mock(async () => ({}));
const mockDeleteBanner = mock(async () => true);
const mockCreateAnnouncement = mock(async () => ({}));
const mockUpdateAnnouncement = mock(async () => ({}));
const mockDeleteAnnouncement = mock(async () => true);
const mockIsAnnouncementReferenced = mock(async () => false);
const mockListPlacements = mock(async () => []);
const mockListAnnouncementOptions = mock(async () => []);
mock.module("@/data/content", () => ({
  listBanners: mockListBanners,
  listAnnouncements: mockListAnnouncements,
  listVisibleBanners: mockListVisibleBanners,
  listPublicAnnouncements: mockListPublicAnnouncements,
  getPublicAnnouncement: mockGetPublicAnnouncement,
  getPlacementByCode: mockGetPlacementByCode,
  getPlacementById: mockGetPlacementById,
  getBannerById: mockGetBannerById,
  getAnnouncementById: mockGetAnnouncementById,
  createBanner: mockCreateBanner,
  updateBanner: mockUpdateBanner,
  deleteBanner: mockDeleteBanner,
  toggleBannerActive: mock(async () => ({})),
  createAnnouncement: mockCreateAnnouncement,
  updateAnnouncement: mockUpdateAnnouncement,
  deleteAnnouncement: mockDeleteAnnouncement,
  toggleAnnouncementActive: mock(async () => ({})),
  isAnnouncementReferenced: mockIsAnnouncementReferenced,
  listPlacements: mockListPlacements,
  listAnnouncementOptions: mockListAnnouncementOptions,
}));

const mockListUsers = mock(async () => ({ items: [], total: 0 }));
const mockRevokeUserCredentials = mock(async () => {});
const mockGetUserAuthStatus = mock(async () => ({ banned: false, role: "admin" }));
mock.module("@/data/users", () => ({
  listUsers: mockListUsers,
  getUserById: mock(async () => null),
  revokeUserCredentials: mockRevokeUserCredentials,
  getUserAuthStatus: mockGetUserAuthStatus,
  getUserDashboardStats: mock(async () => ({ totalUsers: 0, activeUsers: 0, totalRoles: 0, totalOrganizations: 0 })),
  updateUserName: mock(async () => {}),
}));
mock.module("@/data/users-admin", () => ({
  setUserBannedTx: mock(async () => ({ ok: true }) as const),
  updateUserRoleGuarded: mock(async () => ({ ok: true }) as const),
  deleteUserGuarded: mock(async () => ({ ok: true }) as const),
}));
mock.module("@/data/roles", () => ({
  getRoleByName: mock(async () => null),
}));
mock.module("@/data/users-oauth", () => ({
  findBoundAccounts: mock(async () => []),
  findBoundUser: mock(async () => null),
}));
mock.module("@/data/profile", () => ({
  // requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）——默认返回有效 admin 档案
  getProfile: mock(async () => ({ banned: false, role: "admin", email: "admin@example.com", name: "Admin" })),
  listUserSessionsForAdmin: mock(async () => []),
  forceLogoutUser: mock(async () => 0),
  createImpersonationSession: mock(async () => {}),
  stopImpersonationSessions: mock(async () => 0),
}));
mock.module("@/data/audit-logs", () => ({ insertOperationLog: mock(async () => {}) }));
mock.module("@/data/api-keys", () => ({ authenticateApiKey: mock(async () => null) }));

// users.get 的外部角色快照直读两列（动态 import @/db + @/db/schema/users）——mock select 链
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ externalRole: null, externalRoleProvider: null }],
        }),
      }),
    }),
  },
}));
mock.module("@/db/schema/users", () => ({ users: {}, accounts: {}, sessions: {} }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const {
  adminListBanners,
  adminCreateBanner,
  adminUpdateBanner,
  adminDeleteBanner,
  adminToggleBannerActive,
  adminListAnnouncements,
  adminCreateAnnouncement,
  adminUpdateAnnouncement,
  adminDeleteAnnouncement,
  adminToggleAnnouncementActive,
  adminGetAnnouncement,
  adminListPlacements,
  adminListAnnouncementOptions,
} = await import("./content");

const isoDate = "2026-01-01T00:00:00.000Z";

/** procedure 出参形状的样本 Banner（bannerAdminOutputSchema，ISO 字符串时间） */
const sampleBannerAdmin = {
  id: "b1",
  title: "春季大促",
  imageUrl: "https://cdn.example.com/a.png",
  mediaUrl: null,
  mediaType: null,
  linkType: "none",
  linkValue: null,
  linkTarget: "_self",
  placement: { code: "web_home_top", width: 1920, height: 600, mediaModes: "image_video" },
  placementId: "pl_web_home_top",
  channels: ["web"],
  visibleToRoles: null,
  sortOrder: 10,
  isActive: true,
  startsAt: null,
  endsAt: null,
  status: "active",
  createdAt: isoDate,
};

/** procedure 出参形状的样本公告（announcementAdminOutputSchema） */
const sampleAnnouncementAdmin = {
  id: "a1",
  title: "系统维护通知",
  contentType: "alert",
  alertVariant: "warning",
  isPinned: false,
  channels: ["web"],
  visibleToRoles: null,
  isActive: true,
  startsAt: null,
  endsAt: null,
  status: "active",
  createdAt: isoDate,
  content: "今晚 22:00 维护",
};

/** 合法 Banner 表单入参（UI 全量表单形状） */
const validBannerInput = {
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
  sortOrder: 10,
  isActive: true,
  startsAt: null,
  endsAt: null,
};

/** 合法公告表单入参（alert 形态） */
const validAlertInput = {
  title: "系统维护通知",
  contentType: "alert",
  content: "今晚 22:00 维护",
  alertVariant: "warning",
  isPinned: false,
  channels: ["web"],
  visibleToRoles: null,
  isActive: true,
  startsAt: null,
  endsAt: null,
};

/** 启用中的 web 运营位（校验通过基线） */
const activeWebPlacement = {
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
};

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockRequireAdmin.mockReset();
  mockSanitize.mockReset();
  mockListBanners.mockReset();
  mockListAnnouncements.mockReset();
  mockGetBannerById.mockReset();
  mockGetAnnouncementById.mockReset();
  mockGetPlacementByCode.mockReset();
  mockGetPlacementById.mockReset();
  mockListVisibleBanners.mockReset();
  mockListPublicAnnouncements.mockReset();
  mockGetPublicAnnouncement.mockReset();
  mockCreateBanner.mockReset();
  mockUpdateBanner.mockReset();
  mockDeleteBanner.mockReset();
  mockCreateAnnouncement.mockReset();
  mockUpdateAnnouncement.mockReset();
  mockDeleteAnnouncement.mockReset();
  mockIsAnnouncementReferenced.mockReset();
  mockListPlacements.mockReset();
  mockListAnnouncementOptions.mockReset();

  // 默认：管理员已登录且拥有全部权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockRequireAdmin.mockResolvedValue(null);
  mockSanitize.mockImplementation((html: string) => html);
  mockListBanners.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockListAnnouncements.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockGetBannerById.mockResolvedValue(null);
  mockGetAnnouncementById.mockResolvedValue(null);
  mockGetPlacementByCode.mockResolvedValue(null);
  mockGetPlacementById.mockResolvedValue(activeWebPlacement);
  mockCreateBanner.mockResolvedValue(sampleBannerAdmin);
  mockUpdateBanner.mockResolvedValue(sampleBannerAdmin);
  mockDeleteBanner.mockResolvedValue(true);
  mockCreateAnnouncement.mockResolvedValue(sampleAnnouncementAdmin);
  mockUpdateAnnouncement.mockResolvedValue(sampleAnnouncementAdmin);
  mockDeleteAnnouncement.mockResolvedValue(true);
  mockIsAnnouncementReferenced.mockResolvedValue(false);
  mockListPlacements.mockResolvedValue([activeWebPlacement]);
  mockListAnnouncementOptions.mockResolvedValue([]);
});

describe("content Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("鉴权/权限拒绝路径", () => {
    it("未登录时返回 UNAUTHORIZED 且不触达 DAL", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminListBanners({ page: 1 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockListBanners).not.toHaveBeenCalled();
    });

    it("无 content.manage 权限返回 FORBIDDEN", async () => {
      mockGetSession.mockResolvedValue({ user: { id: "user-1", role: "user" } });
      mockHasPermission.mockResolvedValue(false);

      const result = await adminListBanners({ page: 1 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("FORBIDDEN");
      expect(mockListBanners).not.toHaveBeenCalled();
    });
  });

  describe("adminListBanners → serverClient.content.banners.admin.list", () => {
    it("非法分页参数返回 BAD_REQUEST（契约校验接管）", async () => {
      const result = await adminListBanners({ page: 0 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockListBanners).not.toHaveBeenCalled();
    });

    it("合法参数透传给 DAL 并返回分页结果", async () => {
      mockListBanners.mockResolvedValue({
        items: [sampleBannerAdmin],
        total: 1,
        page: 2,
        pageSize: 10,
      });

      const result = await adminListBanners({ page: 2, pageSize: 10, status: "active" });

      expect(result.ok).toBe(true);
      expect(mockListBanners).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2, pageSize: 10, status: "active" }),
        expect.any(Date),
      );
      expect(result.data).toEqual({
        items: [sampleBannerAdmin],
        total: 1,
        page: 2,
        pageSize: 10,
      });
    });

    it("查询抛错 → INTERNAL_ERROR 查询失败", async () => {
      mockListBanners.mockRejectedValue(new Error("db down"));

      const result = await adminListBanners({ page: 1 });

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "查询失败" },
      });
    });
  });

  describe("adminCreateBanner → serverClient.content.banners.admin.create", () => {
    it("运营位不存在或停用 → VALIDATION_ERROR（同源 validateBannerWrite）", async () => {
      mockGetPlacementById.mockResolvedValue(null);

      const result = await adminCreateBanner(validBannerInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockCreateBanner).not.toHaveBeenCalled();
    });

    it("通过校验 → 入库并返回创建结果（审计由 auditWriteMiddleware 落库）", async () => {
      const result = await adminCreateBanner(validBannerInput);

      expect(result.ok).toBe(true);
      expect(mockCreateBanner).toHaveBeenCalledWith(expect.anything(), undefined, expect.any(Date));
    });

    it("入库抛错 → INTERNAL_ERROR 创建失败", async () => {
      mockCreateBanner.mockRejectedValue(new Error("db down"));

      const result = await adminCreateBanner(validBannerInput);

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "创建失败" },
      });
    });
  });

  describe("adminUpdateBanner → 契约 PATCH { id, ...fields } 形状映射", () => {
    it("全量表单映射为 { id, ...fields } 透传并返回更新结果", async () => {
      mockGetBannerById.mockResolvedValue({
        id: "b1",
        ...validBannerInput,
        startsAt: null,
        endsAt: null,
      });

      const result = await adminUpdateBanner("b1", { ...validBannerInput, title: "新标题" });

      expect(result.ok).toBe(true);
      expect(mockGetBannerById).toHaveBeenCalledWith("b1", expect.any(Date));
      expect(mockUpdateBanner).toHaveBeenCalledWith(
        "b1",
        expect.objectContaining({ title: "新标题" }),
        expect.any(Date),
      );
    });

    it("目标不存在 → NOT_FOUND", async () => {
      mockGetBannerById.mockResolvedValue(null);

      const result = await adminUpdateBanner("ghost", validBannerInput);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("更新抛错 → INTERNAL_ERROR 更新失败", async () => {
      mockGetPlacementByCode.mockResolvedValue(activeWebPlacement);
      mockGetBannerById.mockResolvedValue({ id: "b1", ...validBannerInput });
      mockUpdateBanner.mockRejectedValue(new Error("db down"));

      const result = await adminUpdateBanner("b1", validBannerInput);

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "更新失败" },
      });
    });
  });

  describe("adminToggleBannerActive → PATCH { isActive } 承载启停", () => {
    it("单字段 PATCH 合并现有值后更新", async () => {
      mockGetBannerById.mockResolvedValue({ id: "b1", ...validBannerInput });

      const result = await adminToggleBannerActive("b1", false);

      expect(result.ok).toBe(true);
      expect(mockUpdateBanner).toHaveBeenCalledWith(
        "b1",
        expect.objectContaining({ isActive: false }),
        expect.any(Date),
      );
    });

    it("非布尔状态 → BAD_REQUEST（契约校验接管）", async () => {
      const result = await adminToggleBannerActive("b1", "yes" as unknown as boolean);

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockUpdateBanner).not.toHaveBeenCalled();
    });

    it("启停抛错 → INTERNAL_ERROR 操作失败", async () => {
      mockGetBannerById.mockResolvedValue({ id: "b1", ...validBannerInput });
      mockUpdateBanner.mockRejectedValue(new Error("db down"));

      const result = await adminToggleBannerActive("b1", true);

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "操作失败" },
      });
    });
  });

  describe("adminDeleteBanner → serverClient.content.banners.admin.delete", () => {
    it("删除成功返回 { deleted: true }", async () => {
      const result = await adminDeleteBanner("b1");

      expect(result).toEqual({ ok: true, data: { deleted: true } });
      expect(mockDeleteBanner).toHaveBeenCalledWith("b1");
    });

    it("不存在 → NOT_FOUND", async () => {
      mockDeleteBanner.mockResolvedValue(false);

      const result = await adminDeleteBanner("missing");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("删除抛错 → INTERNAL_ERROR 删除失败", async () => {
      mockDeleteBanner.mockRejectedValue(new Error("db down"));

      const result = await adminDeleteBanner("b1");

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "删除失败" },
      });
    });
  });

  describe("adminListAnnouncements → serverClient.content.announcements.admin.list", () => {
    it("非法分页参数返回 BAD_REQUEST", async () => {
      const result = await adminListAnnouncements({ page: 0 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("BAD_REQUEST");
      expect(mockListAnnouncements).not.toHaveBeenCalled();
    });

    it("合法参数透传给 DAL 并返回分页结果", async () => {
      const result = await adminListAnnouncements({ page: 1, pageSize: 20, status: "all" });

      expect(result.ok).toBe(true);
      expect(mockListAnnouncements).toHaveBeenCalled();
    });

    it("查询抛错 → INTERNAL_ERROR 查询失败", async () => {
      mockListAnnouncements.mockRejectedValue(new Error("db down"));

      const result = await adminListAnnouncements({ page: 1 });

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "查询失败" },
      });
    });
  });

  describe("adminCreateAnnouncement → serverClient.content.announcements.admin.create", () => {
    it("alert 公告直接入库（审计由中间件落库）", async () => {
      const result = await adminCreateAnnouncement(validAlertInput);

      expect(result.ok).toBe(true);
      expect(mockCreateAnnouncement).toHaveBeenCalledWith(
        expect.objectContaining({ title: "系统维护通知", contentType: "alert" }),
        undefined,
        expect.any(Date),
      );
    });

    it("rich 正文 sanitize 后为空 → VALIDATION_ERROR 且不入库", async () => {
      mockSanitize.mockReturnValue("");

      const result = await adminCreateAnnouncement({
        ...validAlertInput,
        contentType: "rich",
        alertVariant: null,
        content: "<p>x</p>",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockCreateAnnouncement).not.toHaveBeenCalled();
    });

    it("创建抛错 → INTERNAL_ERROR 创建失败", async () => {
      mockCreateAnnouncement.mockRejectedValue(new Error("db down"));

      const result = await adminCreateAnnouncement(validAlertInput);

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "创建失败" },
      });
    });
  });

  describe("adminUpdateAnnouncement / adminToggleAnnouncementActive → 契约 PATCH", () => {
    it("全量表单映射为 { id, ...fields } 透传并返回更新结果", async () => {
      mockGetAnnouncementById.mockResolvedValue({
        id: "a1",
        ...validAlertInput,
      });

      const result = await adminUpdateAnnouncement("a1", { ...validAlertInput, title: "改" });

      expect(result.ok).toBe(true);
      expect(mockUpdateAnnouncement).toHaveBeenCalledWith(
        "a1",
        expect.objectContaining({ title: "改" }),
        expect.any(Date),
      );
    });

    it("单字段 PATCH 承载启停公告", async () => {
      mockGetAnnouncementById.mockResolvedValue({ id: "a1", ...validAlertInput });

      const result = await adminToggleAnnouncementActive("a1", true);

      expect(result.ok).toBe(true);
      expect(mockUpdateAnnouncement).toHaveBeenCalledWith(
        "a1",
        expect.objectContaining({ isActive: true }),
        expect.any(Date),
      );
    });

    it("更新抛错 → INTERNAL_ERROR 更新失败", async () => {
      mockGetAnnouncementById.mockResolvedValue({ id: "a1", ...validAlertInput });
      mockUpdateAnnouncement.mockRejectedValue(new Error("db down"));

      const result = await adminUpdateAnnouncement("a1", validAlertInput);

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "更新失败" },
      });
    });
  });

  describe("adminDeleteAnnouncement → serverClient.content.announcements.admin.delete", () => {
    it("被 Banner 引用 → CONFLICT 且不删除", async () => {
      mockIsAnnouncementReferenced.mockResolvedValue(true);

      const result = await adminDeleteAnnouncement("a1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("CONFLICT");
      expect(mockDeleteAnnouncement).not.toHaveBeenCalled();
    });

    it("未引用 → 删除并返回 { deleted: true }", async () => {
      const result = await adminDeleteAnnouncement("a1");

      expect(result).toEqual({ ok: true, data: { deleted: true } });
      expect(mockDeleteAnnouncement).toHaveBeenCalledWith("a1");
    });

    it("删除返回 false → NOT_FOUND 公告不存在", async () => {
      mockDeleteAnnouncement.mockResolvedValue(false);

      const result = await adminDeleteAnnouncement("ghost");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
    });

    it("删除抛错 → INTERNAL_ERROR 删除失败", async () => {
      mockDeleteAnnouncement.mockRejectedValue(new Error("db down"));

      const result = await adminDeleteAnnouncement("a1");

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "删除失败" },
      });
    });
  });

  describe("只读数据源", () => {
    it("adminListPlacements 薄壳透传运营位列表", async () => {
      const result = await adminListPlacements();

      expect(result).toEqual({ ok: true, data: [activeWebPlacement] });
      expect(mockListPlacements).toHaveBeenCalled();
    });

    it("运营位查询抛错 → INTERNAL_ERROR 查询失败", async () => {
      mockListPlacements.mockRejectedValue(new Error("db down"));

      const result = await adminListPlacements();

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "查询失败" },
      });
    });

    it("adminListAnnouncementOptions keep-internal：requireAdmin 守卫 + DAL 直调", async () => {
      const result = await adminListAnnouncementOptions();

      expect(result.ok).toBe(true);
      expect(mockRequireAdmin).toHaveBeenCalled();
      expect(mockListAnnouncementOptions).toHaveBeenCalledWith(expect.any(Date));
    });

    it("adminListAnnouncementOptions 鉴权失败直接返回错误", async () => {
      mockRequireAdmin.mockResolvedValue({
        ok: false,
        error: { code: "FORBIDDEN", message: "权限不足" },
      });

      const result = await adminListAnnouncementOptions();

      expect(result).toEqual({
        ok: false,
        error: { code: "FORBIDDEN", message: "权限不足" },
      });
      expect(mockListAnnouncementOptions).not.toHaveBeenCalled();
    });

    it("公告下拉查询抛错 → INTERNAL_ERROR 查询失败", async () => {
      mockListAnnouncementOptions.mockRejectedValue(new Error("db down"));

      const result = await adminListAnnouncementOptions();

      expect(result).toEqual({
        ok: false,
        error: { code: "INTERNAL_ERROR", message: "查询失败" },
      });
    });
  });
});

describe("adminGetAnnouncement → serverClient.content.announcements.admin.get（#122）", () => {
  it("命中 → ok:true 透传 DTO", async () => {
    const dto = { ...sampleAnnouncementAdmin, content: "<p>正文</p>" };
    mockGetAnnouncementById.mockResolvedValue(dto);

    const result = await adminGetAnnouncement("a1");

    expect(result.ok).toBe(true);
    expect(result.data).toEqual(dto);
    expect(mockGetAnnouncementById).toHaveBeenCalledWith("a1", expect.any(Date));
  });

  it("不存在 → NOT_FOUND 公告不存在（pass-through 白名单）", async () => {
    mockGetAnnouncementById.mockResolvedValue(null);

    const result = await adminGetAnnouncement("ghost");

    expect(result).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "公告不存在" },
    });
  });

  it("查询异常 → INTERNAL_ERROR 查询失败（catch 兜底）", async () => {
    mockGetAnnouncementById.mockRejectedValue(new Error("db down"));

    const result = await adminGetAnnouncement("a1");

    expect(result).toEqual({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "查询失败" },
    });
  });

  it("启停更新异常 → INTERNAL_ERROR 操作失败（toggle catch 兜底）", async () => {
    // PATCH 合并需现有行通过全量校验——种子完整合法形状
    mockGetAnnouncementById.mockResolvedValue({ id: "a1", ...validAlertInput });
    mockUpdateAnnouncement.mockRejectedValue(new Error("db down"));

    const result = await adminToggleAnnouncementActive("a1", false);

    expect(result).toEqual({
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "操作失败" },
    });
  });
});
