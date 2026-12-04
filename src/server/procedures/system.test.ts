/**
 * System oRPC Procedure 测试（契约 §7.2.10）
 *
 * - health 公开端点：未登录可访问，DB ok/error 双分支
 * - status：status.view 为 Admin 专属（S1 收紧）→ user 角色 403
 * - version：system.view 为 Admin 专属 → user 角色 403；admin 返回版本与构建信息（不探测 DB）
 * - settings.get：system.view（Admin 专属，S1 收紧）；settings.update：system.edit（Admin 专属）
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { APP_VERSION } from "@/lib/version";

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

const mockInsertOperationLog = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  insertOperationLog: mockInsertOperationLog,
}));

const mockGetAllSettings = mock(async () => ({}));
const mockUpdateSettings = mock(async () => 0);
mock.module("@/data/system-settings", () => ({
  getAllSettings: mockGetAllSettings,
  updateSettings: mockUpdateSettings,
  getSetting: mock(async () => null),
}));

const { call } = await import("@orpc/server");
const { system } = await import("./system");

// ─── 测试数据与工具 ──────────────────────────────────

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
    path: ["system", "health"],
  });
}

/** mock @/db 的 execute（probeDatabase 探测） */
function mockDbExecute(ok: boolean) {
  mock.module("@/db", () => ({
    db: {
      execute: ok
        ? mock(async () => undefined)
        : mock(async () => {
            throw new Error("connection refused");
          }),
    },
  }));
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetProfile.mockReset();
  mockGetSession.mockResolvedValue({ user: null });
  mockGetProfile.mockResolvedValue(null);
});

describe("system.health（公开端点）", () => {
  it("未登录可访问，DB 正常 → status=ok / db=ok", async () => {
    mockDbExecute(true);

    const out = await callProc(system.health, undefined, null);
    expect(out).toMatchObject({ status: "ok", db: "ok" });
    expect(typeof out.version).toBe("string");
    expect(out.version.length).toBeGreaterThan(0);
    expect(out.uptime).toBeGreaterThanOrEqual(0);
  });

  it("DB 异常 → db=error（不抛出）", async () => {
    mockDbExecute(false);

    const out = await callProc(system.health, undefined, null);
    expect(out).toMatchObject({ status: "ok", db: "error" });
  });
});

describe("system.status（Admin 专属）", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(system.status, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（S1 收紧：status.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    const executeMock = mock(async () => undefined);
    mock.module("@/db", () => ({ db: { execute: executeMock } }));

    await expect(callProc(system.status, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("admin 可访问，返回 database 详情", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockDbExecute(true);

    const out = await callProc(system.status, undefined, "admin");
    expect(out).toMatchObject({ status: "ok" });
    expect(out.database.status).toBe("ok");
    expect(out.database.latencyMs).toBeGreaterThanOrEqual(0);
  });
});

describe("system.version（Admin 专属，后台版本查询）", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(system.version, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("user → 403 FORBIDDEN（system.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(system.version, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("admin → 版本与构建信息（版本取自 version.json，不探测 DB）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    const executeMock = mock(async () => {
      throw new Error("version 端点不应探测数据库");
    });
    mock.module("@/db", () => ({ db: { execute: executeMock } }));
    process.env.APP_COMMIT_SHA = "abc1234deadbe";
    process.env.APP_BUILD_TIME = "2026-09-14T00:00:00.000Z";

    try {
      const out = await callProc(system.version, undefined, "admin");
      expect(out.version).toBe(APP_VERSION);
      expect(out.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(out.commitSha).toBe("abc1234deadbe");
      expect(out.buildTime).toBe("2026-09-14T00:00:00.000Z");
      expect(out.uptime).toBeGreaterThanOrEqual(0);
      expect(executeMock).not.toHaveBeenCalled();
    } finally {
      delete process.env.APP_COMMIT_SHA;
      delete process.env.APP_BUILD_TIME;
    }
  });

  it("构建元数据未注入 → commitSha / buildTime 为 null", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    delete process.env.APP_COMMIT_SHA;
    delete process.env.APP_BUILD_TIME;

    const out = await callProc(system.version, undefined, "admin");
    expect(out.commitSha).toBeNull();
    expect(out.buildTime).toBeNull();
  });
});

describe("system.settings", () => {
  it("settings.get 未登录 → 401", async () => {
    await expect(callProc(system.settings.get, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("settings.get：user 角色 → 403（S1 收紧：system.view 为 Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });
    mockGetAllSettings.mockResolvedValue({ "site.name": "OTB" });

    await expect(callProc(system.settings.get, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mockGetAllSettings).not.toHaveBeenCalled();
  });

  it("settings.get 读取 system_settings 键值表（§12.1 落地）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetAllSettings.mockResolvedValue({ "site.name": "OTB" });

    await expect(callProc(system.settings.get, undefined, "admin")).resolves.toEqual({
      "site.name": "OTB",
    });
  });

  it("settings.get 不返回密钥密文，只回传已配置标记", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockGetAllSettings.mockResolvedValue({
      "security.captcha.secret_encrypted": "ciphertext",
      "security.captcha.enabled": "true",
      "email.smtp.password_encrypted": "ciphertext",
    });

    const result = await callProc(system.settings.get, undefined, "admin");
    expect(result["security.captcha.secret_configured"]).toBe("true");
    expect(result["security.captcha.secret_encrypted"]).toBeUndefined();
    expect(result["email.smtp.password_encrypted"]).toBeUndefined();
  });

  it("settings.update：user 角色 → 403（system.edit Admin 专属）", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("normal-user") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "normal-user" });

    await expect(callProc(system.settings.update, { settings: { a: "b" } }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("settings.update：admin 持久化并返回 ok", async () => {
    mockGetSession.mockResolvedValue({ user: sessionUser("admin") });
    mockGetProfile.mockResolvedValue({ id: "u1", role: "admin" });
    mockUpdateSettings.mockResolvedValue(1);

    await expect(callProc(system.settings.update, { settings: { a: "b" } }, "admin")).resolves.toEqual({ ok: true });
    expect(mockUpdateSettings).toHaveBeenCalledWith({ a: "b" }, "u1");
  });
});
