/**
 * role-login-guard 测试（hooks.before 全端点守卫 + databaseHooks 装配守卫）
 *
 * - /sign-in/email：角色禁用拦截（模糊错误 + 审计真实原因）
 * - /sign-up/*：注册开关（REGISTRATION_DISABLED）与 username 查重（USERNAME_TAKEN）
 * - /sign-in/magic-link：注册熔断下未知邮箱不发信（A-03）
 * - /admin/*：白名单封禁（A-17：默认拒绝；只读 4 端点；impersonate 组仅服务端通道）
 * - signUpGuardUserCreateBefore：建号汇合点注册兜底（A-03）
 * - buildTwoFactorChannelGuardBefore：magic-link/OAuth 的 2FA 阻断（A-05，裁决 §9.1-1）
 *
 * @remarks
 * - 依赖模块（@/data/*、@/db、@/db/schema、drizzle-orm）全部 mock
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockGetUserEmailRoleStatus = mock(async () => null);
const mockInsertLoginLog = mock(async () => {});
const mockObserveAuditWriteFailure = mock(() => {});
const mockGetSetting = mock(async () => "true");
const mockGetUserByUsername = mock(async () => false);
const mockGetUserByUsernameRoleStatus = mock(async () => null);
const mockHasCredentialAccount = mock(async () => true);
const mockGetUserAuthStatus = mock(async (_id: string) => null);
const mockCountActiveAdmins = mock(async () => 2);
let mockCachedSession: { user: { id: string; role?: string } } | null = null;

mock.module("@/data/user-lookup", () => ({
  getUserByUsername: mockGetUserByUsername,
  getUserByUsernameRoleStatus: mockGetUserByUsernameRoleStatus,
}));
mock.module("@/data/users", () => ({
  getUserEmailRoleStatus: mockGetUserEmailRoleStatus,
  hasCredentialAccount: mockHasCredentialAccount,
  getUserAuthStatus: mockGetUserAuthStatus,
  countActiveAdmins: mockCountActiveAdmins,
}));
mock.module("@/data/audit-logs", () => ({
  insertLoginLog: mockInsertLoginLog,
  observeAuditWriteFailure: mockObserveAuditWriteFailure,
  AUDIT_OPERATION: {},
}));
mock.module("@/data/system-settings", () => ({ getSetting: mockGetSetting }));
mock.module("@/lib/auth/cached-session", () => ({
  getCachedSession: async () => mockCachedSession,
}));

// A-05 守卫的 2FA 标记查询链（db.select().from().where().limit()）
const mockDbSelectRows = mock(async (): Promise<unknown[]> => []);
const dbChain: Record<string, unknown> = {
  from: () => dbChain,
  where: () => dbChain,
  limit: () => mockDbSelectRows(),
};
mock.module("@/db", () => ({ db: { select: () => dbChain } }));
mock.module("@/db/schema", () => ({
  users: { id: "users.id", twoFactorEnabled: "users.two_factor_enabled", email: "users.email" },
  memberTable: { role: "member.role", organizationId: "member.org", userId: "member.user" },
}));
mock.module("drizzle-orm", () => ({ eq: () => "where", and: () => "where" }));

const {
  buildSignInRoleGuard,
  buildDeleteUserGuard,
  buildTwoFactorChannelGuardBefore,
  assertSignUpAllowed,
  signUpGuardUserCreateBefore,
  readHookPath,
} = await import("./role-login-guard");

const ORIG_ENV = { ...process.env };

beforeEach(() => {
  mockGetUserEmailRoleStatus.mockReset();
  mockInsertLoginLog.mockReset();
  mockObserveAuditWriteFailure.mockReset();
  mockGetSetting.mockReset();
  mockGetUserByUsername.mockReset();
  mockGetUserByUsernameRoleStatus.mockReset();
  mockHasCredentialAccount.mockReset();
  mockDbSelectRows.mockReset();
  mockCachedSession = null;
  mockGetUserEmailRoleStatus.mockResolvedValue(null);
  mockInsertLoginLog.mockResolvedValue(undefined);
  // 默认全部登录方式开启（守卫用例按需覆盖）；注册开关默认 true
  mockGetSetting.mockImplementation(async (key: string) =>
    key === "auth.login_methods" ? JSON.stringify(["password", "magic_link", "email_otp"]) : "true",
  );
  mockGetUserByUsername.mockResolvedValue(false);
  mockGetUserByUsernameRoleStatus.mockResolvedValue(null);
  mockHasCredentialAccount.mockResolvedValue(true);
  mockGetUserAuthStatus.mockReset();
  mockCountActiveAdmins.mockReset();
  mockGetUserAuthStatus.mockResolvedValue(null);
  mockCountActiveAdmins.mockResolvedValue(2);
  mockDbSelectRows.mockResolvedValue([]);
});

afterEach(() => {
  process.env = { ...ORIG_ENV };
});

/** 受信代理测试环境：链右端 10.0.0.1 受信 → 左值即客户端 IP */
function useTrustedProxies() {
  process.env.TRUSTED_PROXIES = "10.0.0.1/32";
}

/** 按 key 覆盖设置项；未覆盖的登录方式键默认全开 */
function useSettings(overrides: Record<string, string> = {}) {
  mockGetSetting.mockImplementation(async (key: string) => {
    if (overrides[key] !== undefined) return overrides[key];
    if (key === "auth.login_methods") {
      return JSON.stringify(["password", "magic_link", "email_otp"]);
    }
    return "true";
  });
}

describe("/delete-user 前置守卫 + /sign-in/username 角色禁用", () => {
  it("admin 自删在发信前 403", async () => {
    mockCachedSession = { user: { id: "admin-1", role: "admin" } };
    await expect(
      buildSignInRoleGuard({ emailConfirmationEnabled: true })({
        path: "/delete-user",
        body: {},
        request: null,
      }),
    ).rejects.toMatchObject({ body: { code: "ADMIN_SELF_DELETE_FORBIDDEN" } });
  });

  it("无邮件 + 无 credential → DELETION_NOT_AVAILABLE；有邮件放行", async () => {
    mockCachedSession = { user: { id: "u-1", role: "normal-user" } };
    mockHasCredentialAccount.mockResolvedValue(false);
    await expect(
      buildSignInRoleGuard({ emailConfirmationEnabled: false })({
        path: "/delete-user",
        body: {},
        request: null,
      }),
    ).rejects.toMatchObject({ body: { code: "DELETION_NOT_AVAILABLE" } });
    await expect(
      buildSignInRoleGuard({ emailConfirmationEnabled: true })({
        path: "/delete-user",
        body: {},
        request: null,
      }),
    ).resolves.toEqual({});
  });

  it("username 登录角色禁用 → 与密码通道同码并审计；启用 → 放行", async () => {
    mockGetUserByUsernameRoleStatus.mockResolvedValue({
      email: "u@x.test",
      roleEnabled: false,
    });
    await expect(
      buildSignInRoleGuard()({ path: "/sign-in/username", body: { username: "Alice" }, request: null }),
    ).rejects.toMatchObject({ body: { code: "INVALID_EMAIL_OR_PASSWORD" } });
    expect(mockInsertLoginLog).toHaveBeenCalledWith(expect.objectContaining({ failReason: "ROLE_DISABLED" }));
    mockGetUserByUsernameRoleStatus.mockResolvedValue({ email: "u@x.test", roleEnabled: true });
    await expect(
      buildSignInRoleGuard()({ path: "/sign-in/username", body: { username: "Alice" }, request: null }),
    ).resolves.toEqual({});
  });

  it("username 注册模式缺 username → USERNAME_REQUIRED", async () => {
    mockGetSetting.mockImplementation(async (k: string) => (k === "registration_identifier" ? "username" : "true"));
    await expect(
      buildSignInRoleGuard()({ path: "/sign-up/email", body: { name: "Alice" }, request: null }),
    ).rejects.toMatchObject({ body: { code: "USERNAME_REQUIRED" } });
  });
});

describe("/sso/register 组织所有者守卫", () => {
  it("未登录 → UNAUTHORIZED", async () => {
    mockCachedSession = null;
    await expect(buildSignInRoleGuard()({ path: "/sso/register", body: {}, request: null })).rejects.toMatchObject({
      status: "UNAUTHORIZED",
    });
  });

  it("平台 admin → 放行", async () => {
    mockCachedSession = { user: { id: "admin-1", role: "admin" } };
    await expect(buildSignInRoleGuard()({ path: "/sso/register", body: {}, request: null })).resolves.toEqual({});
  });

  it("普通用户无组织 → FORBIDDEN", async () => {
    mockCachedSession = { user: { id: "u-1", role: "normal-user" } };
    await expect(buildSignInRoleGuard()({ path: "/sso/register", body: {}, request: null })).rejects.toMatchObject({
      status: "FORBIDDEN",
    });
  });

  it("组织 owner/admin → 放行；普通成员 → FORBIDDEN", async () => {
    mockCachedSession = { user: { id: "u-1", role: "normal-user" } };
    mockDbSelectRows.mockResolvedValue([{ role: "owner" }]);
    await expect(
      buildSignInRoleGuard()({ path: "/sso/register", body: { organizationId: "o-1" }, request: null }),
    ).resolves.toEqual({});

    mockDbSelectRows.mockResolvedValue([{ role: "member" }]);
    await expect(
      buildSignInRoleGuard()({ path: "/sso/register", body: { organizationId: "o-1" }, request: null }),
    ).rejects.toMatchObject({ status: "FORBIDDEN" });
  });
});

describe("buildSignInRoleGuard（hooks.before 全端点）", () => {
  it("非受控端点直接放行（返回 {}）", async () => {
    const guard = buildSignInRoleGuard();
    await expect(guard({ path: "/get-session", body: {}, request: null })).resolves.toEqual({});
  });

  describe("/admin/* 端点白名单（A-17：默认拒绝一切未列名路径）", () => {
    const READ_ONLY = [
      "/admin/get-user",
      "/admin/list-users",
      "/admin/list-user-sessions",
      "/admin/has-permission",
      "/admin/revoke-user-session",
      "/admin/impersonate-user",
      "/admin/stop-impersonating",
    ];
    for (const path of READ_ONLY) {
      it(`受控端点 ${path} 任意通道放行`, async () => {
        const guard = buildSignInRoleGuard();
        await expect(guard({ path, body: {}, request: null })).resolves.toEqual({});
        await expect(
          guard({ path, body: {}, request: new Request("https://app.test/api/auth/admin/x") }),
        ).resolves.toEqual({});
      });
    }

    const RETIRED_OFFICIAL_UI = [
      "/admin/set-role",
      "/admin/update-user",
      "/admin/ban-user",
      "/admin/unban-user",
      "/admin/remove-user",
      "/admin/revoke-user-sessions",
    ];
    for (const path of RETIRED_OFFICIAL_UI) {
      it(`退役官方 Admin 写端点 ${path}：一律拒绝`, async () => {
        const guard = buildSignInRoleGuard();
        await expect(guard({ path, body: {}, request: null })).rejects.toMatchObject({
          body: { code: "ENDPOINT_DISABLED" },
        });
      });
    }

    it("/admin/set-user-password 全通道拒绝（A-17：重置走 W7 专用事务路径）", async () => {
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/admin/set-user-password", body: {}, request: null })).rejects.toMatchObject({
        status: "FORBIDDEN",
        body: { code: "ENDPOINT_DISABLED" },
      });
      await expect(guard({ path: "/admin/set-user-password", body: {} })).rejects.toMatchObject({
        body: { code: "ENDPOINT_DISABLED" },
      });
    });

    it("上游新增未知写端点默认拒绝（白名单不可漂移）", async () => {
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/admin/delete-everything", body: {}, request: null })).rejects.toMatchObject({
        body: { code: "ENDPOINT_DISABLED" },
      });
    });

    it("建号端点仍拒绝（注册熔断/审计/强制改密只走自研事务）", async () => {
      const guard = buildSignInRoleGuard();
      for (const path of ["/admin/create-user"]) {
        await expect(guard({ path, body: {}, request: null })).rejects.toMatchObject({
          body: { code: "ENDPOINT_DISABLED" },
        });
      }
    });
  });

  describe("/sign-up/* 注册开关与注册方式（v2.2.5 C18/C19）", () => {
    it("allow_registration=false → REGISTRATION_DISABLED", async () => {
      mockGetSetting.mockResolvedValue("false");
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-up/email", body: { name: "newbie" }, request: null })).rejects.toMatchObject({
        status: "FORBIDDEN",
        body: { code: "REGISTRATION_DISABLED" },
      });
    });

    it("registration_identifier=username 时重名 → USERNAME_TAKEN", async () => {
      mockGetSetting.mockImplementation(async (k: string) => (k === "registration_identifier" ? "username" : "true"));
      mockGetUserByUsername.mockResolvedValue(true);
      const guard = buildSignInRoleGuard();
      await expect(
        guard({ path: "/sign-up/email", body: { username: "Taken-Name" }, request: null }),
      ).rejects.toMatchObject({ status: "CONFLICT", body: { code: "USERNAME_TAKEN" } });
      expect(mockGetUserByUsername).toHaveBeenCalledWith("taken-name");
    });

    it("username 模式无重名 → 放行", async () => {
      mockGetSetting.mockImplementation(async (k: string) => (k === "registration_identifier" ? "username" : "true"));
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-up/email", body: { username: "fresh-name" } })).resolves.toEqual({});
    });
  });

  describe("登录方式开关（auth.login_methods）", () => {
    it("密码登录关闭 → /sign-in/email 与 /sign-in/username 拒绝", async () => {
      useSettings({ "auth.login_methods": JSON.stringify(["magic_link"]) });
      const guard = buildSignInRoleGuard();
      for (const path of ["/sign-in/email", "/sign-in/username"]) {
        await expect(guard({ path, body: { email: "a@x.test" }, request: null })).rejects.toMatchObject({
          status: "FORBIDDEN",
          body: { code: "LOGIN_METHOD_DISABLED" },
        });
      }
      expect(mockGetUserEmailRoleStatus).not.toHaveBeenCalled();
    });

    it("magic-link 关闭 → 发放与验签端点都拒绝", async () => {
      useSettings({ "auth.login_methods": JSON.stringify(["password"]) });
      const guard = buildSignInRoleGuard();
      for (const path of ["/sign-in/magic-link", "/magic-link/verify"]) {
        await expect(guard({ path, body: { email: "a@x.test" }, request: null })).rejects.toMatchObject({
          body: { code: "LOGIN_METHOD_DISABLED" },
        });
      }
    });

    it("邮箱验证码关闭 → 登录端点与 sign-in 用途发码都拒绝", async () => {
      useSettings({ "auth.login_methods": JSON.stringify(["password"]) });
      const guard = buildSignInRoleGuard();
      for (const path of ["/email-otp/send-verification-otp", "/sign-in/email-otp"]) {
        await expect(
          guard({ path, body: { email: "a@x.test", type: "sign-in" }, request: null }),
        ).rejects.toMatchObject({ body: { code: "LOGIN_METHOD_DISABLED" } });
      }
    });

    it("邮箱验证码关闭不影响邮箱验证/重置用途的发码", async () => {
      useSettings({ "auth.login_methods": JSON.stringify(["password"]) });
      const guard = buildSignInRoleGuard();
      await expect(
        guard({
          path: "/email-otp/send-verification-otp",
          body: { email: "a@x.test", type: "email-verification" },
          request: null,
        }),
      ).resolves.toEqual({});
    });

    it("已启用方式放行；无关端点不读登录方式设置", async () => {
      useSettings();
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-in/email", body: { email: "a@x.test" }, request: null })).resolves.toEqual({});
      mockGetSetting.mockClear();
      await expect(guard({ path: "/get-session", request: null })).resolves.toEqual({});
      expect(mockGetSetting).not.toHaveBeenCalled();
    });
  });

  describe("/sign-in/magic-link 发放守卫（A-03：关闭注册时未知邮箱不发信）", () => {
    it("注册开启 → 放行（存量行为不变）", async () => {
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-in/magic-link", body: { email: "new@x.test" } })).resolves.toEqual({});
      expect(mockGetUserEmailRoleStatus).not.toHaveBeenCalled();
    });

    it("注册关闭 + 未知邮箱 → REGISTRATION_DISABLED + 审计（不发信不建号）", async () => {
      useSettings({ allow_registration: "false" });
      mockGetUserEmailRoleStatus.mockResolvedValue(null);
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-in/magic-link", body: { email: "New@X.test" } })).rejects.toMatchObject({
        status: "FORBIDDEN",
        body: { code: "REGISTRATION_DISABLED" },
      });
      expect(mockGetUserEmailRoleStatus).toHaveBeenCalledWith("new@x.test");
      expect(mockInsertLoginLog).toHaveBeenCalledWith(
        expect.objectContaining({ result: "error", failReason: "MAGIC_LINK_REGISTRATION_DISABLED" }),
      );
    });

    it("审计写入失败 → 仍拒绝（fail-closed，拒绝语义不受审计可用性影响）", async () => {
      useSettings({ allow_registration: "false" });
      mockGetUserEmailRoleStatus.mockResolvedValue(null);
      mockInsertLoginLog.mockRejectedValueOnce(new Error("db down"));
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-in/magic-link", body: { email: "new@x.test" } })).rejects.toMatchObject({
        status: "FORBIDDEN",
        body: { code: "REGISTRATION_DISABLED" },
      });
      expect(mockObserveAuditWriteFailure).toHaveBeenCalled();
    });

    it("注册关闭 + 已知邮箱 → 放行（存量用户 magic-link 登录不受影响）", async () => {
      useSettings({ allow_registration: "false" });
      mockGetUserEmailRoleStatus.mockResolvedValue({ roleEnabled: true });
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-in/magic-link", body: { email: "known@x.test" } })).resolves.toEqual({});
    });

    it("body 无 email → 放行（交由端点校验）", async () => {
      useSettings({ allow_registration: "false" });
      const guard = buildSignInRoleGuard();
      await expect(guard({ path: "/sign-in/magic-link", body: {} })).resolves.toEqual({});
    });
  });
});

describe("assertSignUpAllowed（A-03 统一注册断言）", () => {
  it("开关 false → FORBIDDEN REGISTRATION_DISABLED", async () => {
    mockGetSetting.mockResolvedValue("false");
    await expect(assertSignUpAllowed("email")).rejects.toMatchObject({ body: { code: "REGISTRATION_DISABLED" } });
  });
  it("oauth 通道 → 模糊文案（防信息泄露），同码", async () => {
    mockGetSetting.mockResolvedValue("false");
    await expect(assertSignUpAllowed("oauth")).rejects.toMatchObject({
      body: { code: "REGISTRATION_DISABLED", message: "登录失败，请稍后重试" },
    });
  });
  it("开关 true → 放行", async () => {
    mockGetSetting.mockResolvedValue("true");
    await expect(assertSignUpAllowed("magic-link")).resolves.toBeUndefined();
  });
});

describe("signUpGuardUserCreateBefore（user.create.before 汇合点兜底，A-03）", () => {
  const data = { email: "new@x.test" };

  it("magic-link 验证路径 + 关闭注册 → 拒绝 + 审计归因", async () => {
    mockGetSetting.mockResolvedValue("false");
    await expect(
      signUpGuardUserCreateBefore(data, { path: "/magic-link/verify", request: null }),
    ).rejects.toMatchObject({ body: { code: "REGISTRATION_DISABLED" } });
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ email: "new@x.test", failReason: "MAGIC_LINK_REGISTRATION_DISABLED" }),
    );
  });

  it("OAuth 回调路径 + 关闭注册 → 拒绝 + 审计归因", async () => {
    mockGetSetting.mockResolvedValue("false");
    await expect(signUpGuardUserCreateBefore(data, { path: "/callback/casdoor" })).rejects.toMatchObject({
      body: { code: "REGISTRATION_DISABLED" },
    });
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ failReason: "OAUTH_REGISTRATION_DISABLED" }),
    );
  });

  it("非自助注册通道（如密码登录）→ 放行且不读注册开关", async () => {
    mockGetSetting.mockResolvedValue("false");
    await expect(signUpGuardUserCreateBefore(data, { path: "/sign-in/email" })).resolves.toBe(data);
    expect(mockGetSetting).not.toHaveBeenCalled();
  });

  it("开关开启 → data 原样透传", async () => {
    await expect(signUpGuardUserCreateBefore(data, { path: "/magic-link/verify" })).resolves.toBe(data);
  });

  it("无端点上下文（system action/内部脚本）→ 不属自助注册面，放行", async () => {
    mockGetSetting.mockResolvedValue("false");
    await expect(signUpGuardUserCreateBefore(data, null)).resolves.toBe(data);
    expect(mockGetSetting).not.toHaveBeenCalled();
  });

  it("审计装载失败不改变拒绝语义", async () => {
    mockGetSetting.mockResolvedValue("false");
    const warnSpy = mock(() => {});
    const origError = console.error;
    console.error = warnSpy as never;
    // insertLoginLog 正常但审计模块内抛错路径：模拟插入失败 → observe 计数 → 仍拒绝
    mockInsertLoginLog.mockRejectedValueOnce(new Error("db down"));
    await expect(signUpGuardUserCreateBefore(data, { path: "/magic-link/verify" })).rejects.toMatchObject({
      body: { code: "REGISTRATION_DISABLED" },
    });
    console.error = origError;
  });
});

describe("buildTwoFactorChannelGuardBefore（A-05：2FA 用户 magic-link/OAuth 阻断）", () => {
  const hook = () => buildTwoFactorChannelGuardBefore();

  it("magic-link 验证 + twoFactorEnabled=true → TWO_FACTOR_REQUIRED + 审计", async () => {
    mockDbSelectRows.mockResolvedValue([{ twoFactorEnabled: true, email: "u@x.test" }]);
    await expect(hook()({ userId: "u1" }, { path: "/magic-link/verify", request: null })).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "TWO_FACTOR_REQUIRED" },
    });
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", result: "error", failReason: "MAGIC_LINK_2FA_BLOCKED" }),
    );
  });

  it("OAuth 回调 + twoFactorEnabled=true → 拒绝（模糊文案）+ 审计 OAUTH 归因", async () => {
    mockDbSelectRows.mockResolvedValue([{ twoFactorEnabled: true, email: "u@x.test" }]);
    await expect(hook()({ userId: "u1" }, { path: "/callback/casdoor" })).rejects.toMatchObject({
      body: { code: "TWO_FACTOR_REQUIRED", message: "登录失败，请稍后重试" },
    });
    expect(mockInsertLoginLog).toHaveBeenCalledWith(expect.objectContaining({ failReason: "OAUTH_2FA_BLOCKED" }));
  });

  it("sign-in/social + 2FA → 同样阻断", async () => {
    mockDbSelectRows.mockResolvedValue([{ twoFactorEnabled: true, email: null }]);
    await expect(hook()({ userId: "u1" }, { path: "/sign-in/social" })).rejects.toMatchObject({
      body: { code: "TWO_FACTOR_REQUIRED" },
    });
  });

  it("twoFactorEnabled=false → 放行（现状语义保持）", async () => {
    mockDbSelectRows.mockResolvedValue([{ twoFactorEnabled: false, email: "u@x.test" }]);
    await expect(hook()({ userId: "u1" }, { path: "/magic-link/verify" })).resolves.toBeUndefined();
    expect(mockInsertLoginLog).not.toHaveBeenCalled();
  });

  it("密码通道（/sign-in/email、/two-factor/verify）不受影响", async () => {
    mockDbSelectRows.mockResolvedValue([{ twoFactorEnabled: true, email: "u@x.test" }]);
    await expect(hook()({ userId: "u1" }, { path: "/two-factor/verify" })).resolves.toBeUndefined();
    await expect(hook()({ userId: "u1" }, { path: "/sign-in/email" })).resolves.toBeUndefined();
    expect(mockDbSelectRows).not.toHaveBeenCalled(); // 阻断集外不查库
  });

  it("无端点上下文/未知路径 → 放行（内部/system 会话创建）", async () => {
    await expect(hook()({ userId: "u1" }, null)).resolves.toBeUndefined();
    await expect(hook()({ userId: "u1" }, { path: "/admin/impersonate-user" })).resolves.toBeUndefined();
  });

  it("用户行不存在 → 放行（fail-open 仅限无标记；拒绝面由后续守卫兜底）", async () => {
    mockDbSelectRows.mockResolvedValue([]);
    await expect(hook()({ userId: "ghost" }, { path: "/magic-link/verify" })).resolves.toBeUndefined();
  });

  it("审计写入失败不阻断拒绝（fail-closed）", async () => {
    mockDbSelectRows.mockResolvedValue([{ twoFactorEnabled: true, email: "u@x.test" }]);
    mockInsertLoginLog.mockRejectedValueOnce(new Error("db down"));
    await expect(hook()({ userId: "u1" }, { path: "/magic-link/verify" })).rejects.toMatchObject({
      body: { code: "TWO_FACTOR_REQUIRED" },
    });
    expect(mockObserveAuditWriteFailure).toHaveBeenCalled();
  });
});

describe("/sign-in/email 角色禁用拦截（防枚举）", () => {
  it("未知邮箱 → 放行且不写审计（交由密码验证自然失败）", async () => {
    const guard = buildSignInRoleGuard();
    await expect(
      guard({ path: "/sign-in/email", body: { email: "nobody@example.com" }, request: null }),
    ).resolves.toEqual({});
    expect(mockInsertLoginLog).not.toHaveBeenCalled();
  });

  it("邮箱缺失或非字符串 → 放行（不查询用户）", async () => {
    const guard = buildSignInRoleGuard();
    await expect(guard({ path: "/sign-in/email", body: { email: 42 } })).resolves.toEqual({});
    await expect(guard({ path: "/sign-in/email" })).resolves.toEqual({});
    expect(mockGetUserEmailRoleStatus).not.toHaveBeenCalled();
  });

  it("角色被禁用 → 抛与密码错误完全一致的模糊错误，并记录真实原因（受信链左值 IP）", async () => {
    useTrustedProxies();
    mockGetUserEmailRoleStatus.mockResolvedValue({ roleEnabled: false });
    const guard = buildSignInRoleGuard();

    await expect(
      guard({
        path: "/sign-in/email",
        body: { email: "Disabled@Example.com" },
        request: new Request("https://app.test/api/auth/sign-in/email", {
          headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1", "user-agent": "vitest-agent" },
        }),
      }),
    ).rejects.toMatchObject({
      status: "UNAUTHORIZED",
      body: { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
    });

    expect(mockGetUserEmailRoleStatus).toHaveBeenCalledWith("disabled@example.com");
    expect(mockInsertLoginLog).toHaveBeenCalledWith({
      email: "disabled@example.com",
      ip: "203.0.113.7",
      userAgent: "vitest-agent",
      result: "error",
      failReason: "ROLE_DISABLED",
    });
  });

  it("审计写入失败不阻断角色禁用拒绝（fail-closed 仍拒绝）", async () => {
    mockGetUserEmailRoleStatus.mockResolvedValue({ roleEnabled: false });
    mockInsertLoginLog.mockRejectedValueOnce(new Error("db down"));
    const guard = buildSignInRoleGuard();
    await expect(guard({ path: "/sign-in/email", body: { email: "a@b.com" }, request: null })).rejects.toMatchObject({
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
    });
  });

  it("角色启用 → 放行且不写审计", async () => {
    mockGetUserEmailRoleStatus.mockResolvedValue({ roleEnabled: true });
    const guard = buildSignInRoleGuard();
    await expect(guard({ path: "/sign-in/email", body: { email: "ok@example.com" } })).resolves.toEqual({});
    expect(mockInsertLoginLog).not.toHaveBeenCalled();
  });
});

describe("readHookPath（databaseHook 端点路径解析）", () => {
  it("context.path 优先；缺失回退 request.url 路径；均无 → null", () => {
    expect(readHookPath({ path: "/magic-link/verify" })).toBe("/magic-link/verify");
    expect(readHookPath({ request: new Request("http://x.test/api/auth/magic-link/verify") })).toBe(
      "/api/auth/magic-link/verify",
    );
    expect(readHookPath(null)).toBeNull();
  });
});

describe("buildDeleteUserGuard（user.deleteUser.beforeDelete）", () => {
  it("admin 自删 → ADMIN_SELF_DELETE_FORBIDDEN", async () => {
    const guard = buildDeleteUserGuard();
    await expect(guard({ id: "admin-1", role: "admin" })).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "ADMIN_SELF_DELETE_FORBIDDEN" },
    });
  });

  it("无 credential 账号（OAuth-only）→ DELETION_NOT_AVAILABLE", async () => {
    mockHasCredentialAccount.mockResolvedValue(false);
    const guard = buildDeleteUserGuard();
    await expect(guard({ id: "u1", role: "normal-user" })).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { code: "DELETION_NOT_AVAILABLE" },
    });
  });

  it("普通用户有 credential 账号 → 放行", async () => {
    const guard = buildDeleteUserGuard();
    await expect(guard({ id: "u1", role: "normal-user" })).resolves.toBeUndefined();
  });
});
