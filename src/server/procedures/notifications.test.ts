/**
 * Notifications oRPC Procedure 测试（契约 §7.2.8）
 *
 * - 仅本人作用域：list/unreadCount/markRead/markAllRead 需登录；
 *   markRead 越权/不存在 → 404 模糊
 * - adminSend：notifications.edit 为 Admin 专属 → user 角色 403；
 *   all/role/user 三种目标解析；targetRole/targetUserId 缺失 → 400
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));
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

const mockListNotifications = mock(async () => ({ items: [], total: 0, page: 1, pageSize: 20 }));
const mockCountUnreadNotifications = mock(async () => 0);
const mockMarkNotificationRead = mock(async () => false);
const mockMarkAllNotificationsRead = mock(async () => 0);
const mockCreateNotification = mock(async () => ({}));
const mockCreateNotifications = mock(async () => 0);
mock.module("@/data/notifications", () => ({
  listNotifications: mockListNotifications,
  countUnreadNotifications: mockCountUnreadNotifications,
  markNotificationRead: mockMarkNotificationRead,
  markAllNotificationsRead: mockMarkAllNotificationsRead,
  createNotification: mockCreateNotification,
  createNotifications: mockCreateNotifications,
}));

const mockInsertOperationLog = mock(async () => {});
const mockRecordAuditEvent = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
  recordAuditEvent: mockRecordAuditEvent,
}));

const { call } = await import("@orpc/server");
const { notifications } = await import("./notifications");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

const sampleNotification = {
  id: "n1",
  type: "system" as const,
  title: "系统维护",
  content: "今晚维护",
  link: null,
  isRead: false,
  createdAt: new Date(isoDate),
};

function sessionUser(role: string) {
  return { id: "u1", email: "alice@example.com", name: "Alice", role };
}

function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? { id: "u1", email: "alice@example.com", name: "Alice", role } : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

async function callProc(proc: unknown, input: unknown, role: string | null) {
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["notifications", "list"],
  });
}

/** 构造 users 表 select 链（adminSend 目标解析；from/where 可 await 且可链式） */
function makeUsersSelectMock(rows: { id: string }[]) {
  // from 返回 Promise<rows>（all 分支直接 await）；同时挂 .where
  // where 返回 Promise<rows>（role 分支直接 await）；同时挂 .limit（user 分支）
  const limit = mock(async () => rows);
  const wherePromise = Promise.resolve(rows) as Promise<{ id: string }[]> & {
    limit: ReturnType<typeof mock>;
  };
  wherePromise.limit = limit;
  const where = mock(() => wherePromise);
  const fromPromise = Promise.resolve(rows) as Promise<{ id: string }[]> & {
    where: ReturnType<typeof mock>;
  };
  fromPromise.where = where;
  const from = mock(() => fromPromise);
  mock.module("@/db", () => ({ db: { select: mock(() => ({ from })) } }));
  return { from, where, limit };
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockListNotifications.mockReset();
  mockCountUnreadNotifications.mockReset();
  mockMarkNotificationRead.mockReset();
  mockMarkAllNotificationsRead.mockReset();
  mockCreateNotification.mockReset();
  mockCreateNotifications.mockReset();
  mockInsertOperationLog.mockReset();
  mockRecordAuditEvent.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
  mockListNotifications.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
  mockCountUnreadNotifications.mockResolvedValue(0);
  mockMarkNotificationRead.mockResolvedValue(false);
  mockMarkAllNotificationsRead.mockResolvedValue(0);
  mockCreateNotification.mockResolvedValue({});
  // 真实 DAL 返回「实际写入条数」；桩按收件人数回填，否则 adminSend 的 sent 恒为 0
  mockCreateNotifications.mockImplementation(async (params: { userIds: readonly string[] }) => params.userIds.length);
});

describe("notifications.list / unreadCount / markAllRead", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(notifications.list, {}, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("list 按本人 userId 分页查询并序列化日期", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockListNotifications.mockResolvedValue({
      items: [sampleNotification],
      total: 1,
      page: 2,
      pageSize: 50,
    });

    const out = await callProc(notifications.list, { page: 2, pageSize: 50 }, "user");
    expect(mockListNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", page: 2, pageSize: 50 }),
    );
    expect(mockListNotifications.mock.calls[0]?.[0]).not.toHaveProperty("readFilter");
    expect(out).toMatchObject({ total: 1, page: 2, pageSize: 50 });
    expect(out.items[0]).toMatchObject({ id: "n1", createdAt: isoDate });
  });

  it("list 的 readFilter 透传到 DAL（服务端过滤，不由前端内存筛）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockListNotifications.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });

    await callProc(notifications.list, { readFilter: "unread" }, "user");

    expect(mockListNotifications).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", readFilter: "unread" }));
  });

  it("unreadCount 返回本人未读数", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockCountUnreadNotifications.mockResolvedValue(3);

    await expect(callProc(notifications.unreadCount, undefined, "user")).resolves.toEqual({
      count: 3,
    });
  });

  it("markAllRead 返回生效条数", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockMarkAllNotificationsRead.mockResolvedValue(5);

    await expect(callProc(notifications.markAllRead, undefined, "user")).resolves.toEqual({
      affected: 5,
    });
  });
});

describe("notifications.markRead", () => {
  it("本人通知标记成功", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockMarkNotificationRead.mockResolvedValue(true);

    await expect(callProc(notifications.markRead, { id: "n1" }, "user")).resolves.toEqual({
      ok: true,
    });
    expect(mockMarkNotificationRead).toHaveBeenCalledWith("n1", "u1");
  });

  it("非本人/不存在 → 404 模糊", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockMarkNotificationRead.mockResolvedValue(false);

    await expect(callProc(notifications.markRead, { id: "n9" }, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("notifications.adminSend（Admin 专属）", () => {
  it("normal-user 角色 → 403 FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(
      callProc(
        notifications.adminSend,
        { targetType: "all", title: "公告", content: "内容", type: "system" },
        "normal-user",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mockCreateNotification).not.toHaveBeenCalled();
  });

  it("targetType=all 全量发送", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    makeUsersSelectMock([{ id: "u1" }, { id: "u2" }]);

    const out = await callProc(
      notifications.adminSend,
      { targetType: "all", title: "公告", content: "内容", type: "system" },
      "admin",
    );
    expect(out).toEqual({ sent: 2 });
    expect(mockCreateNotifications).toHaveBeenCalledTimes(1);
    expect(mockCreateNotifications).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["u1", "u2"] }));
    // #127/#128 回归：扁平路由域单次写操作恰好 1 条审计（基座双实现器根治前为 2 条）
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
    expect(mockCreateNotifications).toHaveBeenCalledWith(expect.objectContaining({ title: "公告", type: "system" }));
  });

  it("targetType=role 按角色筛选（含 targetRole 缺失 → 400）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });

    await expect(
      callProc(notifications.adminSend, { targetType: "role", title: "a", content: "b", type: "todo" }, "admin"),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    makeUsersSelectMock([{ id: "u2" }]);
    const out = await callProc(
      notifications.adminSend,
      { targetType: "role", targetRole: "user", title: "a", content: "b", type: "todo" },
      "admin",
    );
    expect(out).toEqual({ sent: 1 });
  });

  it("targetType=user 定向发送（targetUserId 缺失 → 400；目标不存在 → 404 不静默空发）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });

    await expect(
      callProc(notifications.adminSend, { targetType: "user", title: "a", content: "b", type: "security" }, "admin"),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    makeUsersSelectMock([{ id: "u9" }]);
    const out = await callProc(
      notifications.adminSend,
      { targetType: "user", targetUserId: "u9", title: "a", content: "b", type: "security" },
      "admin",
    );
    expect(out).toEqual({ sent: 1 });
    expect(mockCreateNotifications).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["u9"], type: "security" }),
    );

    makeUsersSelectMock([]);
    await expect(
      callProc(
        notifications.adminSend,
        { targetType: "user", targetUserId: "ghost", title: "a", content: "b", type: "security" },
        "admin",
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
