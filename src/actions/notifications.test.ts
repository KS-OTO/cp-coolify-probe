/**
 * 管理员消息通知 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳语义：actions 全部经 serverClient（真中间件链：authMiddleware →
 * auditWriteMiddleware → requireAuthMiddleware → procedure handler）执行，
 * 业务逻辑单源于 src/server/procedures/notifications.ts；本测试只验证：
 * - 鉴权错误映射（UNAUTHORIZED）
 * - 本地校验（契约 paginationInputSchema 无 status 维度 → VALIDATION_ERROR）
 * - 组合壳数据拼装（adminListNotifications：list + unreadCount 并行 + status
 *   内存过滤，data 键名 items/total/page/pageSize/unreadCount）
 * - 薄壳透传（markRead 归属校验 NOT_FOUND / markAllRead affected；写审计由
 *   auditWriteMiddleware 落库）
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
mock.module("@/lib/auth", () => ({
  auth: {
    api: { getSession: mockWrappedGetSession },
    $context: Promise.resolve({ password: { hash: mock(async () => "mocked-salt:mocked-hash") } }),
  },
}));

// users 等 procedure 静态导入权限常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mock(async () => true),
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

const mockListNotifications = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockCountUnreadNotifications = mock(async () => 0);
const mockMarkNotificationRead = mock(async () => true);
const mockMarkAllNotificationsRead = mock(async () => 0);
const mockCreateNotifications = mock(async (input: { userIds: readonly string[] }) => input.userIds.length);
mock.module("@/data/notifications", () => ({
  listNotifications: mockListNotifications,
  countUnreadNotifications: mockCountUnreadNotifications,
  markNotificationRead: mockMarkNotificationRead,
  markAllNotificationsRead: mockMarkAllNotificationsRead,
  createNotification: mock(async () => ({})),
  createNotifications: mockCreateNotifications,
}));

mock.module("@/data/users", () => ({
  listUsers: mock(async () => ({ items: [], total: 0 })),
  getUserById: mock(async () => null),
  revokeUserCredentials: mock(async () => {}),
  getUserAuthStatus: mock(async () => ({ banned: false, role: "admin" })),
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
  getProfile: mock(async () => ({ banned: false, role: "admin", email: "admin@example.com", name: "Admin" })),
  listUserSessionsForAdmin: mock(async () => []),
  forceLogoutUser: mock(async () => 0),
  createImpersonationSession: mock(async () => {}),
  stopImpersonationSessions: mock(async () => 0),
}));
/** 审计桩入参（recordAuditEvent 映射后的行形状，仅测试关注字段） */
interface AuditLogRow {
  operationType?: string;
  metadata?: unknown;
  targetResource?: string;
  [key: string]: unknown;
}
const mockInsertOperationLog = mock(async (_row: AuditLogRow) => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
  recordAuditEvent: async (input: {
    userId?: string;
    userName?: string;
    action: string;
    resource?: string;
    targetId?: string;
    summary?: string;
    ip?: string;
    requestId?: string;
    actorRole?: string;
    status?: string;
    errorCode?: string;
    metadata?: unknown;
    source?: string;
  }) =>
    mockInsertOperationLog({
      userId: input.userId,
      userName: input.userName,
      operationType: input.action,
      targetResource: input.resource ?? input.action.split(".")[0],
      targetId: input.targetId,
      summary: input.summary,
      ip: input.ip,
      requestId: input.requestId,
      actorRole: input.actorRole,
      status: input.status ?? "success",
      errorCode: input.errorCode,
      metadata: input.metadata,
      source: input.source ?? "legacy",
    }),
  AUDIT_STATUS: { SUCCESS: "success", ERROR: "error" },
  AUDIT_SOURCE: { AUTH_HOOK: "auth-hook", PLUGIN_HOOK: "plugin-hook", ORPC: "orpc", LEGACY: "legacy" },
}));
mock.module("@/data/api-keys", () => ({ authenticateApiKey: mock(async () => null) }));

/**
 * `@/db` mock：`select().from().where()` 兼容两种消费方式——
 * - 直接 await（adminSend 受众列表：all/role）
 * - `.limit(1)`（adminSend 单用户解析 / users.get 外部角色快照）
 *
 * 测试通过 `audienceRows` / `audienceSingleRow` / `lastWhereSql` 注入与断言。
 */
let audienceRows: Array<{ id: string; banned?: boolean }> = [];
/** undefined → 默认外部角色快照行；null → 查无此人；对象 → 单用户行 */
let audienceSingleRow: Record<string, unknown> | null | undefined;
/** 最近一次 where() 的 SQL（用于断言角色过滤条件） */
let lastWhereSql: unknown;

mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (sql: unknown) => {
          lastWhereSql = sql;
          return {
            limit: async () => {
              if (audienceSingleRow === null) return [];
              return [audienceSingleRow ?? { externalRole: null, externalRoleProvider: null }];
            },
            // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
            then: async (resolve: (rows: unknown) => unknown) => resolve(audienceRows),
          };
        },
      }),
    }),
  },
}));
mock.module("@/db/schema/users", () => ({ users: {}, accounts: {}, sessions: {} }));

// 静态导入会先于 mock.module 执行，导致拿不到 mock 的模块，故必须动态导入
const { adminListNotifications, adminMarkNotificationRead, adminMarkAllNotificationsRead, adminSendNotification } =
  await import("./notifications");

/** DAL 返回形状的一条未读通知行（Date 时间，由 procedure 序列化为 ISO） */
const unreadRow = {
  id: "n1",
  type: "security" as const,
  title: "新设备登录",
  content: "检测到新设备登录您的账号",
  link: null,
  isRead: false,
  createdAt: new Date("2026-08-01T02:00:00.000Z"),
};

/** DAL 返回形状的一条已读通知行 */
const readRow = {
  ...unreadRow,
  id: "n2",
  title: "系统维护完成",
  isRead: true,
};

beforeEach(() => {
  mockGetSession.mockReset();
  mockListNotifications.mockReset();
  mockCountUnreadNotifications.mockReset();
  mockMarkNotificationRead.mockReset();
  mockMarkAllNotificationsRead.mockReset();
  mockCreateNotifications.mockReset();
  mockInsertOperationLog.mockReset();

  // 默认：管理员已登录
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", name: "管理员", role: "admin" } });
  mockListNotifications.mockResolvedValue({
    items: [unreadRow, readRow],
    total: 2,
    page: 1,
    pageSize: 20,
  });
  mockCountUnreadNotifications.mockResolvedValue(1);
  mockMarkNotificationRead.mockResolvedValue(true);
  mockMarkAllNotificationsRead.mockResolvedValue(2);
  mockCreateNotifications.mockImplementation(async (input: { userIds: readonly string[] }) => input.userIds.length);
  audienceRows = [];
  audienceSingleRow = undefined;
  lastWhereSql = undefined;
});

describe("notifications Server Actions（薄壳：真 oRPC 中间件链）", () => {
  describe("adminListNotifications（组合壳：list + unreadCount 并行）", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminListNotifications({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockListNotifications).not.toHaveBeenCalled();
    });

    it("非法分页参数（page=0）返回 VALIDATION_ERROR（本地 schema 前置校验）", async () => {
      const result = await adminListNotifications({ page: 0 });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockListNotifications).not.toHaveBeenCalled();
    });

    it("status 非法返回 VALIDATION_ERROR", async () => {
      const result = await adminListNotifications({ status: "archived" });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockListNotifications).not.toHaveBeenCalled();
    });

    it("成功时默认 status=all：并行调用 list（不带 readFilter）与 unreadCount，items 全量返回（ISO 序列化）", async () => {
      const result = await adminListNotifications({ page: 2, pageSize: 10 });

      expect(result.ok).toBe(true);
      expect(mockListNotifications).toHaveBeenCalledTimes(1);
      expect(mockCountUnreadNotifications).toHaveBeenCalledTimes(1);
      expect(mockListNotifications.mock.calls[0]?.[0]).toMatchObject({
        page: 2,
        pageSize: 10,
      });
      // all 在 DAL 边界表达为「缺省」，不传 readFilter 键
      expect(mockListNotifications.mock.calls[0]?.[0]).not.toHaveProperty("readFilter");
      const data = result.data as {
        items: { id: string; createdAt: string }[];
        total: number;
        page: number;
        pageSize: number;
        unreadCount: number;
      };
      expect(data.unreadCount).toBe(1);
      expect(data.total).toBe(2);
      expect(data.page).toBe(1); // 契约回显 DAL result.page
      expect(data.pageSize).toBe(20); // 契约回显 DAL result.pageSize
      expect(data.items.map((n) => n.id)).toEqual(["n1", "n2"]);
      expect(data.items[0]?.createdAt).toBe("2026-08-01T02:00:00.000Z");
    });

    it("status=unread 透传 readFilter 给契约（不在本层过滤 items）", async () => {
      const result = await adminListNotifications({ status: "unread" });

      expect(result.ok).toBe(true);
      expect(mockListNotifications.mock.calls[0]?.[0]).toMatchObject({ readFilter: "unread" });
      const data = result.data as { items: { id: string }[]; unreadCount: number };
      expect(data.items.map((n) => n.id)).toEqual(["n1", "n2"]);
      expect(data.unreadCount).toBe(1);
    });

    it("status=read 透传 readFilter=read（筛选与 total 由 DAL 决定）", async () => {
      const result = await adminListNotifications({ status: "read" });

      expect(result.ok).toBe(true);
      expect(mockListNotifications.mock.calls[0]?.[0]).toMatchObject({ readFilter: "read" });
      const data = result.data as { items: { id: string }[] };
      expect(data.items.map((n) => n.id)).toEqual(["n1", "n2"]);
    });

    it("procedure 抛错返回 INTERNAL_ERROR", async () => {
      mockListNotifications.mockRejectedValue(new Error("db down"));

      const result = await adminListNotifications({});

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminMarkNotificationRead → serverClient.notifications.markRead", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminMarkNotificationRead("n1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockMarkNotificationRead).not.toHaveBeenCalled();
    });

    it("id 为空返回 VALIDATION_ERROR 且不触达 procedure", async () => {
      const result = await adminMarkNotificationRead("");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("VALIDATION_ERROR");
      expect(mockMarkNotificationRead).not.toHaveBeenCalled();
    });

    it("成功时按本人调用 DAL，写审计由 auditWriteMiddleware 落库（UPDATE）", async () => {
      const result = await adminMarkNotificationRead("n1");

      expect(result.ok).toBe(true);
      expect(mockMarkNotificationRead).toHaveBeenCalledWith("n1", "admin-1");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(
        expect.objectContaining({
          operationType: "notification.update",
          targetResource: "notification",
          targetId: "n1",
        }),
      );
    });

    it("DAL 返回 false（非本人/不存在）→ 404 模糊 NOT_FOUND 并记录失败审计", async () => {
      mockMarkNotificationRead.mockResolvedValue(false);

      const result = await adminMarkNotificationRead("n1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(
        expect.objectContaining({ status: "error", errorCode: "NOT_FOUND" }),
      );
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockMarkNotificationRead.mockRejectedValue(new Error("db down"));

      const result = await adminMarkNotificationRead("n1");

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });

  describe("adminMarkAllNotificationsRead → serverClient.notifications.markAllRead", () => {
    it("未登录时返回 UNAUTHORIZED", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminMarkAllNotificationsRead();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockMarkAllNotificationsRead).not.toHaveBeenCalled();
    });

    it("成功时按本人调用 DAL，返回 affected 并写审计 UPDATE", async () => {
      const result = await adminMarkAllNotificationsRead();

      expect(result.ok).toBe(true);
      expect((result.data as { affected: number }).affected).toBe(2);
      expect(mockMarkAllNotificationsRead).toHaveBeenCalledWith("admin-1");
      expect(mockInsertOperationLog).toHaveBeenCalledWith(
        expect.objectContaining({
          operationType: "notification.update",
          targetResource: "notification",
        }),
      );
    });

    it("DAL 抛错返回 INTERNAL_ERROR", async () => {
      mockMarkAllNotificationsRead.mockRejectedValue(new Error("db down"));

      const result = await adminMarkAllNotificationsRead();

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("INTERNAL_ERROR");
    });
  });
  describe("adminSendNotification → serverClient.notifications.adminSend", () => {
    it("audience=all：向非禁用用户批量发送并返回实际创建数", async () => {
      audienceRows = [{ id: "u1" }, { id: "u2" }, { id: "u3" }];

      const result = await adminSendNotification({
        title: "系统维护",
        body: "今晚 23:00 起维护 30 分钟",
        audience: { kind: "all" },
        level: "info",
      });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ created: 3 });
      expect(mockCreateNotifications).toHaveBeenCalledWith(
        expect.objectContaining({
          userIds: ["u1", "u2", "u3"],
          type: "system",
          title: "系统维护",
          content: "今晚 23:00 起维护 30 分钟",
        }),
      );
    });

    it("audience=role：按角色过滤受众（SQL 命中角色名）并映射 level=warning→todo", async () => {
      audienceRows = [{ id: "u1" }, { id: "u2" }];

      const result = await adminSendNotification({
        title: "教师公告",
        body: "请提交本学期教学计划",
        audience: { kind: "role", role: "teacher" },
        level: "warning",
      });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ created: 2 });
      expect(JSON.stringify(lastWhereSql)).toContain("teacher");
      expect(mockCreateNotifications).toHaveBeenCalledWith(
        expect.objectContaining({ userIds: ["u1", "u2"], type: "todo" }),
      );
    });

    it("audience=user：目标用户存在时只发一人并映射 level=critical→security", async () => {
      audienceSingleRow = { id: "u9", banned: false };

      const result = await adminSendNotification({
        title: "账号异常",
        body: "检测到异常登录，请立即修改密码",
        audience: { kind: "user", userId: "u9" },
        level: "critical",
      });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ created: 1 });
      expect(mockCreateNotifications).toHaveBeenCalledWith(
        expect.objectContaining({ userIds: ["u9"], type: "security" }),
      );
    });

    it("audience=user：目标用户不存在返回 NOT_FOUND 且不写通知", async () => {
      audienceSingleRow = null;

      const result = await adminSendNotification({
        title: "账号异常",
        body: "正文",
        audience: { kind: "user", userId: "missing" },
        level: "info",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("NOT_FOUND");
      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });

    it("非法输入（空标题 / 超长标题）返回 VALIDATION_ERROR 且不触达 procedure", async () => {
      const blank = await adminSendNotification({
        title: "   ",
        body: "正文",
        audience: { kind: "all" },
        level: "info",
      });
      const tooLong = await adminSendNotification({
        title: "x".repeat(101),
        body: "正文",
        audience: { kind: "all" },
        level: "info",
      });

      expect(blank.ok).toBe(false);
      expect(blank.error?.code).toBe("VALIDATION_ERROR");
      expect(tooLong.ok).toBe(false);
      expect(tooLong.error?.code).toBe("VALIDATION_ERROR");
      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });

    it("收件人超过 500 时分两批插入（500 + 1）", async () => {
      audienceRows = Array.from({ length: 501 }, (_, index) => ({ id: `u${index}` }));

      const result = await adminSendNotification({
        title: "全量公告",
        body: "覆盖全部用户",
        audience: { kind: "all" },
        level: "info",
      });

      expect(result.ok).toBe(true);
      expect(result.data).toEqual({ created: 501 });
      expect(mockCreateNotifications).toHaveBeenCalledTimes(2);
      const batches = mockCreateNotifications.mock.calls.map((call) => call[0].userIds.length);
      expect(batches).toEqual([500, 1]);
    });

    it("审计写 notification.send，metadata 含受众与数量、不含正文", async () => {
      audienceRows = [{ id: "u1" }];
      const body = "机密正文-不应进入审计";

      await adminSendNotification({
        title: "公告",
        body,
        audience: { kind: "all" },
        level: "info",
      });

      const auditCall = mockInsertOperationLog.mock.calls.find((call) => call[0].operationType === "notification.send");
      const auditPayload = auditCall?.[0];
      expect(auditPayload).toBeDefined();
      expect(auditPayload?.metadata).toEqual({
        audience: { kind: "all" },
        level: "info",
        created: 1,
      });
      expect(JSON.stringify(auditPayload)).not.toContain(body);
    });

    it("未登录时返回 UNAUTHORIZED 且不发送", async () => {
      mockGetSession.mockResolvedValue({ user: null });

      const result = await adminSendNotification({
        title: "公告",
        body: "正文",
        audience: { kind: "all" },
        level: "info",
      });

      expect(result.ok).toBe(false);
      expect(result.error?.code).toBe("UNAUTHORIZED");
      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });
  });
});
