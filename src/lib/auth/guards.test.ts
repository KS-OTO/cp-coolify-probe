/**
 * 公共鉴权守卫单元测试
 *
 * 用户故事（红线 10）：作为系统管理员，我希望禁用用户后其既有会话立即失效、
 * 无法再调用任何自助或管理操作，以便"禁用"真正即时生效。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));

const mockGetSession = mock(async () => ({ user: null }));
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

// guards 红线 10 实时兜底：DB 实时 banned/role 判定（mock 默认放行）
const mockGetUserAuthStatus = mock(async () => ({ banned: false, role: "admin" }));
mock.module("@/data/users", () => ({ getUserAuthStatus: mockGetUserAuthStatus }));

// cached-session 经 @/lib/auth 取 auth，无需单独 mock；guards 只依赖 getCachedSession
const {
  requireAdmin,
  requireAdminWithSession,
  requireUserWithSession,
  resolveCaller,
  resolveCallerFromSession,
  resolveCallerFromCachedSession,
} = await import("./guards");

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetUserAuthStatus.mockReset();
  mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "admin" });
});

describe("requireAdminWithSession（管理员鉴权）", () => {
  it("未登录 → UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: null });
    const result = await requireAdminWithSession();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("UNAUTHORIZED");
  });

  it("banned 管理员 → FORBIDDEN（快照级）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "admin", banned: true } });
    const result = await requireAdminWithSession();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("cookieCache 快照未过期但 DB 已禁用 → FORBIDDEN（红线 10 实时兜底）", async () => {
    // 快照仍报告未禁用
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "admin", banned: false } });
    // DB 已实时禁用（300s 窗口内）
    mockGetUserAuthStatus.mockResolvedValue({ banned: true, role: "admin" });
    const result = await requireAdminWithSession();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("cookieCache 快照 role=admin 但 DB 已降权 → FORBIDDEN（降权窗口兜底）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "admin" } });
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "user" });
    const result = await requireAdminWithSession();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("非管理员 → FORBIDDEN（实时 role 为事实源：快照与 DB 均非 admin）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "user" } });
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "user" });
    const result = await requireAdminWithSession();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("FORBIDDEN");
  });

  it("管理员通过并携带会话（判别联合可收窄）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    const result = await requireAdminWithSession();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.user.id).toBe("admin-1");
    }
  });
});

describe("requireAdmin（旧签名兼容）", () => {
  it("通过返回 null", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    expect(await requireAdmin()).toBeNull();
  });

  it("banned 管理员返回错误（非 null）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "admin-1", role: "admin", banned: true } });
    const result = await requireAdmin();
    expect(result).not.toBeNull();
    expect(result?.error?.code).toBe("FORBIDDEN");
  });
});

describe("requireUserWithSession（登录用户鉴权）", () => {
  it("普通用户通过（不要求 admin）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "user" } });
    const result = await requireUserWithSession();
    expect(result.ok).toBe(true);
  });

  it("banned 普通用户 → FORBIDDEN", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", role: "user", banned: true } });
    const result = await requireUserWithSession();
    expect(result.ok).toBe(false);
  });
});

describe("resolveCaller（契约 2：统一调用方解析，A-24 实时复核）", () => {
  it("有效会话 → AuthCaller 全字段（role/banned 取 DB 实时值，非快照）", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "u1", role: "user", banned: false },
      session: { id: "s1", activeOrganizationId: "org-9" },
    });
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "admin", roleEnabled: true });
    const caller = await resolveCaller(new Headers({ cookie: "session=abc" }));
    expect(caller).toEqual({
      userId: "u1",
      role: "admin", // DB 实时值覆盖快照 "user"
      banned: false,
      banExpires: null,
      activeOrganizationId: "org-9",
      sessionExists: true,
      roleEnabled: true,
      // A-37：会话未带 mustChangePassword 键 → 严格 true 判定为 false
      mustChangePassword: false,
      twoFactorEnabled: false,
    });
  });

  it("会话携带 mustChangePassword=true → AuthCaller 透出（A-37 拦截依据）", async () => {
    mockGetSession.mockResolvedValue({
      user: { id: "u1", role: "user", banned: false, mustChangePassword: true },
      session: { id: "s1", activeOrganizationId: null },
    });
    mockGetUserAuthStatus.mockResolvedValue({ banned: false, role: "user", roleEnabled: true });
    const caller = await resolveCaller(new Headers({ cookie: "session=abc" }));
    expect(caller?.mustChangePassword).toBe(true);
  });

  it("无会话 → null（未认证）", async () => {
    mockGetSession.mockResolvedValue(null);
    expect(await resolveCaller(new Headers())).toBeNull();
  });

  it("getSession 抛错 → null（fail-closed，不 500）", async () => {
    mockGetSession.mockRejectedValue(new Error("db down"));
    expect(await resolveCaller(new Headers())).toBeNull();
  });

  it("用户已被删除（DB 无行）→ null（吊销立即生效，V-AUTH-5 语义）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" }, session: {} });
    mockGetUserAuthStatus.mockResolvedValue(null);
    expect(await resolveCaller(new Headers())).toBeNull();
  });

  it("封禁：banned=true 携带 banExpires（ISO 字符串与 Date 两种序列化形态）", async () => {
    const iso = "2026-11-30T00:00:00.000Z";
    mockGetSession.mockResolvedValue({ user: { id: "u1", banned: false, banExpires: iso }, session: {} });
    mockGetUserAuthStatus.mockResolvedValue({ banned: true, role: "normal-user", roleEnabled: true });
    const caller = await resolveCaller(new Headers());
    expect(caller?.banned).toBe(true);
    expect(caller?.banExpires).toBeInstanceOf(Date);
    expect(caller?.banExpires?.toISOString()).toBe(iso);

    mockGetSession.mockResolvedValue({ user: { id: "u1", banExpires: new Date(iso) }, session: {} });
    expect((await resolveCaller(new Headers()))?.banExpires?.toISOString()).toBe(iso);
  });

  it("非法/缺失 banExpires → null", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", banExpires: "not-a-date" }, session: {} });
    expect((await resolveCaller(new Headers()))?.banExpires).toBeNull();
  });

  it("无 activeOrganizationId → null（字段缺省安全）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1" } });
    const caller = await resolveCaller(new Headers());
    expect(caller?.activeOrganizationId).toBeNull();
    expect(caller?.sessionExists).toBe(true);
  });

  it("resolveCallerFromSession：复用既有会话响应，不再调 getSession（无重复 get-session）", async () => {
    const before = mockGetSession.mock.calls.length;
    const caller = await resolveCallerFromSession({
      user: { id: "u1", role: "admin" },
      session: { activeOrganizationId: "org-1" },
    });
    expect(caller?.userId).toBe("u1");
    expect(caller?.activeOrganizationId).toBe("org-1");
    expect(mockGetSession.mock.calls.length).toBe(before);
  });

  it("resolveCallerFromCachedSession：经请求级缓存取会话并实时复核", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u9" }, session: {} });
    const caller = await resolveCallerFromCachedSession();
    expect(caller).not.toBeNull();
    expect(caller?.userId).toBe("u9");
  });
});
