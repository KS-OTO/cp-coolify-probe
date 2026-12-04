/**
 * Profile oRPC Procedure 测试（契约 §7.2.7）
 *
 * - 仅本人作用域：全部 procedure 需登录（requireAuthMiddleware）
 * - get/update：404 模糊（用户不存在）；update 条件构建字段
 * - changePassword：auth.api.changePassword 成功/旧密码错误(400 → PASSWORD_INCORRECT)/无会话(401)
 * - changeEmail：唯一性冲突 → EMAIL_CHANGE_CONFLICT(409)；成功置 emailVerified=false
 * - sessions：标记 isCurrent（会话通道）；revokeSession：禁止吊销当前会话(SESSION_REVOKE_SELF)
 * - delete：软删除
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

// ─── 依赖 mock ──────────────────────────────────────

const mockGetSession = mock(async () => ({ user: null }));
const mockChangePassword = mock(async () => {});
const mockUpdateUser = mock(async () => ({ id: "u1" }));
// W7：authenticateSession 以 returnHeaders:true 调用 getSession——适配层保持
// mockGetSession 的 payload 直返测试契约
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};

mock.module("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: mockWrappedGetSession,
      changePassword: mockChangePassword,
      updateUser: mockUpdateUser,
    },
  },
}));

const mockGetProfile = mock(async () => null);
const mockListProfileSessions = mock(async () => []);
const mockRevokeProfileSession = mock(async () => false);
const mockForceLogoutUser = mock(async () => 0);
mock.module("@/data/profile", () => ({
  getProfile: mockGetProfile,
  listProfileSessions: mockListProfileSessions,
  revokeProfileSession: mockRevokeProfileSession,
  forceLogoutUser: mockForceLogoutUser,
  listUserSessionsForAdmin: mock(async () => []),
}));

const mockSoftDeleteUser = mock(async () => false);
mock.module("@/data/users", () => ({
  softDeleteUser: mockSoftDeleteUser,
}));

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const { call } = await import("@orpc/server");
const { APIError } = await import("better-auth");
const { profile } = await import("./profile");

// ─── 测试数据与工具 ──────────────────────────────────

const isoDate = "2026-01-01T00:00:00.000Z";

const sampleProfile = {
  id: "u1",
  name: "Alice",
  email: "alice@example.com",
  emailVerified: true,
  image: null,
  bio: null,
  timezone: null,
  locale: null,
  role: "user",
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
    path: ["profile", "get"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockChangePassword.mockReset();
  mockGetProfile.mockReset();
  mockUpdateUser.mockReset();
  mockListProfileSessions.mockReset();
  mockRevokeProfileSession.mockReset();
  mockSoftDeleteUser.mockReset();

  mockGetSession.mockResolvedValue({ user: null });
  mockChangePassword.mockResolvedValue(undefined);
  mockGetProfile.mockResolvedValue(null);
  mockUpdateUser.mockResolvedValue({ id: "u1" });
  mockListProfileSessions.mockResolvedValue([]);
  mockRevokeProfileSession.mockResolvedValue(false);
  mockSoftDeleteUser.mockResolvedValue(false);
});

describe("profile.get", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(profile.get, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("登录后返回本人资料 DTO", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue(sampleProfile);

    const out = await callProc(profile.get, undefined, "user");
    expect(mockGetProfile).toHaveBeenCalledWith("u1");
    expect(out).toMatchObject({ id: "u1", name: "Alice", createdAt: isoDate, role: "user" });
  });

  it("用户不存在 → 404 NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    // requireAuthMiddleware 先查一次（通过），handler 再查一次（null → 404）
    mockGetProfile.mockResolvedValueOnce({ id: "u1", role: "user" }).mockResolvedValueOnce(null);

    await expect(callProc(profile.get, undefined, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("profile.update", () => {
  it("条件构建字段走 auth.api.updateUser（S8：校验/审计统一）并返回最新资料", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue(sampleProfile);
    mockUpdateUser.mockResolvedValue({ id: "u1" });

    const out = await callProc(profile.update, { name: "Bob", bio: "Hello" }, "user");
    expect(mockUpdateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { name: "Bob", bio: "Hello" },
        headers: expect.any(Headers),
      }),
    );
    expect(out.name).toBe("Alice");
  });

  it("auth.api 401（会话失效）→ 401 UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockUpdateUser.mockRejectedValue(new APIError(401, { message: "UNAUTHORIZED" }));

    await expect(callProc(profile.update, { name: "Bob" }, "user")).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("更新后用户不存在 → 404", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockUpdateUser.mockResolvedValue({ id: "u1" });
    // requireAuthMiddleware 先查一次（通过），handler 再查一次（null → 404）
    mockGetProfile.mockResolvedValueOnce(sampleProfile).mockResolvedValueOnce(null);

    await expect(callProc(profile.update, { name: "Bob" }, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("profile.changePassword", () => {
  it("旧密码正确 → 返回 { ok: true }", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockChangePassword.mockResolvedValue(undefined);

    await expect(
      callProc(profile.changePassword, { oldPassword: "old-pass", newPassword: "new-pass-123" }, "user"),
    ).resolves.toEqual({ ok: true });
    expect(mockChangePassword).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          currentPassword: "old-pass",
          newPassword: "new-pass-123",
          // S3：改密后吊销其他设备会话
          revokeOtherSessions: true,
        },
      }),
    );
  });

  it("旧密码错误（400）→ 业务错误 PASSWORD_INCORRECT", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockChangePassword.mockRejectedValue(new APIError(400, { message: "INVALID_PASSWORD" }));

    await expect(
      callProc(profile.changePassword, { oldPassword: "wrong", newPassword: "new-pass-123" }, "user"),
    ).rejects.toMatchObject({ code: "PASSWORD_INCORRECT" });
  });

  it("无会话（401）→ UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockChangePassword.mockRejectedValue(new APIError(401, { message: "UNAUTHORIZED" }));

    await expect(
      callProc(profile.changePassword, { oldPassword: "old", newPassword: "new-pass-123" }, "user"),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("profile.changeEmail 已移除（S2）", () => {
  it("契约不再暴露 changeEmail（无邮件基础设施 + 无凭证复核接管链）", () => {
    const mod = require("./profile") as Record<string, unknown>;
    expect(mod.profile.changeEmail).toBeUndefined();
  });
});

describe("profile.sessions / revokeSession", () => {
  it("sessions 返回会话列表并标记 isCurrent（当前会话 id 来自 headers）", async () => {
    mockGetSession.mockResolvedValue({
      user: sessionUser("user"),
      session: { id: "s2" },
    });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockListProfileSessions.mockResolvedValue([
      {
        id: "s1",
        ipAddress: null,
        userAgent: null,
        createdAt: new Date(isoDate),
        expiresAt: new Date(isoDate),
        isCurrent: false,
      },
      {
        id: "s2",
        ipAddress: null,
        userAgent: null,
        createdAt: new Date(isoDate),
        expiresAt: new Date(isoDate),
        isCurrent: true,
      },
    ]);

    const out = await callProc(profile.sessions, undefined, "user");
    expect(mockListProfileSessions).toHaveBeenCalledWith("u1", "s2");
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ id: "s2", isCurrent: true, createdAt: isoDate });
  });

  it("revokeSession 禁止吊销当前会话 → 403 SESSION_REVOKE_SELF", async () => {
    mockGetSession.mockResolvedValue({
      user: sessionUser("user"),
      session: { id: "s2" },
    });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });

    await expect(callProc(profile.revokeSession, { id: "s2" }, "user")).rejects.toMatchObject({
      code: "SESSION_REVOKE_SELF",
    });
    expect(mockRevokeProfileSession).not.toHaveBeenCalled();
  });

  it("revokeSession 吊销其他会话成功", async () => {
    mockGetSession.mockResolvedValue({
      user: sessionUser("user"),
      session: { id: "s2" },
    });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockRevokeProfileSession.mockResolvedValue(true);

    await expect(callProc(profile.revokeSession, { id: "s1" }, "user")).resolves.toEqual({
      ok: true,
    });
    expect(mockRevokeProfileSession).toHaveBeenCalledWith("s1", "u1");
  });

  it("revokeSession 越权/不存在 → 404 模糊", async () => {
    mockGetSession.mockResolvedValue({
      user: sessionUser("user"),
      session: { id: "s2" },
    });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockRevokeProfileSession.mockResolvedValue(false);

    await expect(callProc(profile.revokeSession, { id: "s9" }, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("profile.delete / activities", () => {
  it("delete 软删除本人账号", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockSoftDeleteUser.mockResolvedValue(true);

    await expect(callProc(profile.delete, undefined, "user")).resolves.toBeUndefined();
    expect(mockSoftDeleteUser).toHaveBeenCalledWith("u1");
  });

  it("delete：admin 角色 → 403（P1-8 修复，服务端拦截自助注销）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });

    await expect(callProc(profile.delete, undefined, "admin")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockSoftDeleteUser).not.toHaveBeenCalled();
  });

  it("delete 用户不存在 → 404", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });
    mockSoftDeleteUser.mockResolvedValue(false);

    await expect(callProc(profile.delete, undefined, "user")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("activities 返回空数组（P2 预留）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "user" });

    await expect(callProc(profile.activities, undefined, "user")).resolves.toEqual([]);
  });
});
