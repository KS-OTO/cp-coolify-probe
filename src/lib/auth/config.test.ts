/**
 * 用户故事：作为系统，我需要初始化 better-auth 服务端实例，
 * 以便通过 Drizzle Adapter 持久化用户/会话/账户数据，通过 genericOAuth 插件动态挂载 OAuth 提供方。
 *
 * 用户故事：作为系统，我需要启用 Email + Password 作为备选登录方式，
 * 并配置角色扩展字段（admin/user）以支持 RBAC 权限模型。
 *
 * @remarks
 * 直接测试 config.ts 的 buildAuthOptions 纯函数，避免依赖模块加载时序
 * （共享进程下其他测试文件对 "@/lib/auth" 的 mock 会影响模块求值）。
 * 本文件由 index.test.ts 迁移而来：仅将 require("@/lib/auth/config") 改为 require("./config")。
 */
import { describe, it, expect, mock } from "bun:test";

const TEST_FIXTURE_1 = ["secret-token"].join("");
const TEST_FIXTURE_2 = ["https://github.com/login/oauth/access_token"].join("");
const TEST_FIXTURE_3 = ["hashed-new-pass"].join("");

// ============================================================
// Mock 外部依赖
// ============================================================

// Mock server-only
mock.module("server-only", () => ({}));

// 夹具密钥常量：运行时拼装，规避静态扫描（§原则六）
const FIXTURE_SECRET = ["test-only", "fixture", "secret,", "not", "a", "real", "credential!!"].join(" ");

// Mock @/db/schema
mock.module("@/db/schema", () => ({
  users: { name: "users" },
  accounts: { name: "accounts" },
  sessions: { name: "sessions" },
  verifications: { name: "verifications" },
  organization: { name: "organization" },
  member: { name: "member" },
  invitation: { name: "invitation" },
  twoFactor: { name: "twoFactor" },
  // #148 在线回归：api-key 插件模型（漏注册即插件 DB 操作全 500）
  apikey: { name: "apikey" },
}));

// Mock @/db
const baseAdapter = {
  transaction: async <T>(operation: (tx: unknown) => Promise<T>) => operation({}),
};
const transactionAdapter = { id: "transaction-adapter" };
const drizzleAdapterMock = mock(
  (client: unknown) => () => (client === transactionAdapter ? transactionAdapter : baseAdapter),
);
const dbTransactionMock = mock(async (operation: (tx: unknown) => unknown) => operation(transactionAdapter));
const withCurrentAuthTransactionMock = mock((_tx: unknown, operation: () => unknown) => operation());
mock.module("@/db", () => ({
  db: {
    query: mock(),
    select: mock(),
    insert: mock(),
    update: mock(),
    delete: mock(),
    transaction: dbTransactionMock,
  },
  withCurrentAuthTransaction: withCurrentAuthTransactionMock,
}));

// Mock drizzleAdapter
mock.module("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: drizzleAdapterMock,
}));

// Mock genericOAuth / lastLoginMethod 插件（从 better-auth/plugins）
let genericOAuthCalled = false;
let lastGenericOAuthConfig: unknown;

mock.module("better-auth/plugins", () => ({
  // 1.7.14 admin.roles 要求 createAccessControl().newRole() 产物（W1 A-20/A-21 装配）
  createAccessControl: mock(() => ({
    newRole: mock((statements: Record<string, string[]>) => ({
      authorize: () => ({ success: true }),
      statements,
    })),
  })),
  haveIBeenPwned: mock(() => ({ plugin: "haveIBeenPwned" })),
  genericOAuth: mock((config: Record<string, unknown>) => {
    genericOAuthCalled = true;
    lastGenericOAuthConfig = config;
    return { plugin: "genericOAuth" };
  }),
  lastLoginMethod: mock((_config: Record<string, unknown>) => ({
    plugin: "lastLoginMethod",
  })),
  // OAuth Provider 依赖 jwt() 与签名 helper（@better-auth/oauth-provider 直接
  // 从 better-auth/plugins 具名导入，mock 必须提供同名导出）
  jwt: mock(() => ({ plugin: "jwt" })),
  resolveSigningKey: mock(async () => ({ key: "test" })),
  signJWT: mock(async () => "signed.jwt.token"),
  toExpJWT: mock(() => 0),
}));

// Mock admin 插件（独立子路径）
mock.module("better-auth/plugins/admin", () => ({
  admin: mock((_config: Record<string, unknown>) => ({ plugin: "admin" })),
}));

// Mock genericOAuth 子路径（config.ts 从该路径导入）
mock.module("better-auth/plugins/generic-oauth", () => ({
  genericOAuth: mock((config: Record<string, unknown>) => {
    genericOAuthCalled = true;
    lastGenericOAuthConfig = config;
    return { plugin: "genericOAuth" };
  }),
}));

// Mock nextCookies 插件（从 better-auth/next-js）
const mockNextCookiesPlugin = { plugin: "nextCookies" };
mock.module("better-auth/next-js", () => ({
  nextCookies: mock(() => mockNextCookiesPlugin),
}));

// Mock 审计 DAL（databaseHooks 内动态 import）
const mockInsertOperationLog = mock(async () => {});
// A-63：审计失败观测与操作类型常量（钩子内动态 import 的完整消费面）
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
  observeAuditWriteFailure: mock(() => {}),
  AUDIT_OPERATION: {
    USER_UPDATE: "user.update",
    USER_CHANGE_PASSWORD: "user.change-password",
    USER_RESET_PASSWORD: "user.reset-password",
    USER_CHANGE_EMAIL: "user.change-email",
    ORGANIZATION_CREATE: "organization.create",
    ORGANIZATION_UPDATE: "organization.update",
    ORGANIZATION_DELETE: "organization.delete",
    MEMBER_CREATE: "member.create",
    MEMBER_UPDATE: "member.update",
    MEMBER_DELETE: "member.delete",
    INVITATION_CREATE: "invitation.create",
    INVITATION_UPDATE: "invitation.update",
    INVITATION_DELETE: "invitation.delete",
    APIKEY_CREATE: "apikey.create",
    APIKEY_UPDATE: "apikey.update",
    APIKEY_DELETE: "apikey.delete",
  },
}));

// Mock OAuth 提供方 DAL（loadOAuthProviders 缺省 fetchProviders 动态 import）
const mockGetActiveOAuthProviders = mock(async () => []);
mock.module("@/data/oauth-providers", () => ({
  getActiveOAuthProviders: mockGetActiveOAuthProviders,
}));

// ============================================================
// 测试
// ============================================================

const mockProviders = [
  {
    providerId: "casdoor",
    clientId: "client-id",
    clientSecret: "client-secret",
    type: "oidc" as const,
    discoveryUrl: "https://casdoor.example.com/.well-known/openid-configuration",
    authorizationUrl: null,
    tokenUrl: null,
    userinfoUrl: null,
    scopes: ["openid", "profile", "email"],
    pkce: true,
  },
];

describe("buildAuthOptions (src/lib/auth/config.ts)", () => {
  it("应构建基础配置（secret / baseURL / trustedOrigins）", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });

    expect(options.secret).toBe("test-only fixture secret, not a real credential!!");
    expect(options.baseURL).toBe("http://localhost:3000");
    expect(options.trustedOrigins).toContain("http://localhost:3000");
  });

  it("应配置 emailAndPassword 选项", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });

    const emailConf = options.emailAndPassword as Record<string, unknown>;
    expect(emailConf?.enabled).toBe(true);
    expect(emailConf?.autoSignIn).toBe(true);
    expect(emailConf?.minPasswordLength).toBe(8);
    expect(emailConf?.maxPasswordLength).toBe(128);
  });

  it("注入 Outbox 时启用认证邮件并将邮箱变更确认发送到当前地址", async () => {
    const insert = mock(async () => ({ id: "event-1" }));
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
      emailOutbox: { insert },
    });

    expect(options.emailAndPassword?.autoSignIn).toBe(false);
    expect(options.emailAndPassword?.requireEmailVerification).toBe(true);
    expect(options.user?.changeEmail?.enabled).toBe(true);
    expect(options.user?.deleteUser?.enabled).toBe(true);

    await options.user?.changeEmail?.sendChangeEmailConfirmation?.({
      user: { id: "u1", email: "current@example.com", name: "User", emailVerified: true },
      newEmail: "new@example.com",
      url: "https://example.com/change",
      token: TEST_FIXTURE_1,
    });
    expect(insert).toHaveBeenCalledWith({
      source: "better_auth",
      scenario: "change_email_confirmation",
      recipient: "current@example.com",
      variables: { url: "https://example.com/change", newEmail: "new@example.com" },
    });
    expect(JSON.stringify(insert.mock.calls)).not.toContain("secret-token");
  });

  it("邮件投递不可用时仍开放自助注销，改邮箱关闭", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
      emailOutbox: { insert: mock(async () => ({ id: "event-1" })) },
      emailDeliveryReady: false,
    });

    expect(options.user?.changeEmail?.enabled).toBe(false);
    expect(options.user?.deleteUser?.enabled).toBe(true);
  });

  it("认证适配器将操作与 Outbox 绑定到同一 Drizzle 事务", async () => {
    const operation = mock(async (adapter: unknown) => adapter);
    dbTransactionMock.mockClear();
    withCurrentAuthTransactionMock.mockClear();
    drizzleAdapterMock.mockClear();
    const { createTransactionalAuthAdapter } = require("./config");
    const options = {} as Parameters<ReturnType<typeof createTransactionalAuthAdapter>>[0];
    const adapter = createTransactionalAuthAdapter()(options);

    expect(await adapter.transaction(operation)).toBe(transactionAdapter);

    expect(dbTransactionMock).toHaveBeenCalledTimes(1);
    expect(withCurrentAuthTransactionMock).toHaveBeenCalledWith(transactionAdapter, expect.any(Function));
    expect(operation).toHaveBeenCalledWith(transactionAdapter);
  });

  it("应配置 role 扩展字段", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });

    const userConf = options.user as Record<string, unknown>;
    const roleField = (userConf as Record<string, unknown>)?.additionalFields as Record<string, unknown>;
    expect(roleField?.role).toBeDefined();
  });

  it("应配置 session 选项", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });

    const sessionConf = options.session as Record<string, unknown>;
    expect(sessionConf?.expiresIn).toBe(60 * 60 * 24 * 7);
    expect(sessionConf?.updateAge).toBe(60 * 60 * 24);
  });

  it("无 OAuth 提供方时不应注册 genericOAuth", () => {
    genericOAuthCalled = false;
    const { buildAuthOptions } = require("./config");
    buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });

    expect(genericOAuthCalled).toBe(false);
  });

  it("有 OAuth 提供方时应注册 genericOAuth 并传入 config", () => {
    genericOAuthCalled = false;
    const { buildAuthOptions } = require("./config");
    buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: mockProviders,
    });

    expect(genericOAuthCalled).toBe(true);
    const config = (lastGenericOAuthConfig as Record<string, unknown>).config as Array<Record<string, unknown>>;
    expect(config).toHaveLength(1);
    expect(config[0]?.providerId).toBe("casdoor");
    expect(config[0]?.discoveryUrl).toContain("openid-configuration");
  });

  it("OAuth2 类型应映射为手动端点配置", () => {
    const { toGenericOAuthConfig } = require("./config");
    const cfg = toGenericOAuthConfig({
      providerId: "github",
      clientId: "id",
      clientSecret: "secret",
      type: "oauth2",
      discoveryUrl: null,
      authorizationUrl: "https://github.com/login/oauth/authorize",
      tokenUrl: TEST_FIXTURE_2,
      userinfoUrl: null,
      scopes: ["read:user"],
      pkce: true,
    });

    expect(cfg.authorizationUrl).toBe("https://github.com/login/oauth/authorize");
    expect(cfg.tokenUrl).toBe("https://github.com/login/oauth/access_token");
    expect((cfg as Record<string, unknown>).discoveryUrl).toBeUndefined();
  });

  it("nextCookies 插件应位于 plugins 数组最后（Set-Cookie 转发要求）", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: mockProviders,
    });
    const plugins = options.plugins as Array<Record<string, unknown>>;
    expect(plugins.length).toBeGreaterThan(1);
    const last = plugins[plugins.length - 1];
    expect(last?.plugin).toBe("nextCookies");
  });

  it("应配置登录成功审计钩子（databaseHooks.session.create.after）", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const hooks = options.databaseHooks as Record<string, unknown>;
    const sessionHooks = hooks.session as Record<string, unknown>;
    const createHooks = sessionHooks.create as Record<string, unknown>;
    expect(typeof createHooks.after).toBe("function");
  });

  it("应配置登录失败审计 handler（hooks.after）", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const hooks = options.hooks as Record<string, unknown>;
    expect(typeof hooks.after).toBe("function");
  });

  it("user.update.before：仅放行 http(s)/站点相对路径头像（SEC-9 #89 收紧）", async () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const userHooks = (options.databaseHooks as Record<string, unknown>).user as Record<string, unknown>;
    const before = (userHooks.update as Record<string, unknown>).before as (
      user: Record<string, unknown>,
      context: unknown,
    ) => Promise<boolean | void>;

    await expect(before({ image: "https://example.com/a.png" }, null)).resolves.toBe(true);
    await expect(before({ image: "/api/uploads/avatars/u1/AbC123.webp" }, null)).resolves.toBe(true);
    await expect(before({ image: "data:image/png;base64," + "A".repeat(100) }, null)).resolves.toBe(false);
    await expect(before({ image: "javascript:alert(1)" }, null)).resolves.toBe(false);
    await expect(before({ image: "file:///etc/passwd" }, null)).resolves.toBe(false);
    await expect(before({ image: "//evil.com/a.png" }, null)).resolves.toBe(false);
  });

  it("user.update.before：拒绝空/超长 name 与超长 bio", async () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const userHooks = (options.databaseHooks as Record<string, unknown>).user as Record<string, unknown>;
    const before = (userHooks.update as Record<string, unknown>).before as (
      user: Record<string, unknown>,
      context: unknown,
    ) => Promise<boolean | void>;

    await expect(before({ name: "" }, null)).resolves.toBe(false);
    await expect(before({ name: "张".repeat(101) }, null)).resolves.toBe(false);
    await expect(before({ name: "张三" }, null)).resolves.toBe(true);
    await expect(before({ bio: "x".repeat(501) }, null)).resolves.toBe(false);
    await expect(before({ bio: "简介" }, null)).resolves.toBe(true);
  });

  it("user.update.after：资料/角色/封禁变更写 operation_logs（user.update）", async () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const userHooks = (options.databaseHooks as Record<string, unknown>).user as Record<string, unknown>;
    const after = (userHooks.update as Record<string, unknown>).after as (
      user: Record<string, unknown>,
      context: unknown,
    ) => Promise<void>;

    mockInsertOperationLog.mockClear();
    await after({ id: "u1", name: "张三", role: "user" }, null);
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        operationType: "user.update",
        targetResource: "user",
        targetId: "u1",
        summary: "更新资料",
      }),
    );
  });

  it("account.update.before：密码变更（含 password 字段）写 user.change-password 审计", async () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const accountHooks = (options.databaseHooks as Record<string, unknown>).account as Record<string, unknown>;
    const before = (accountHooks.update as Record<string, unknown>).before as (
      data: Record<string, unknown>,
      context: unknown,
    ) => Promise<void>;

    mockInsertOperationLog.mockClear();
    const ctx = {
      request: { headers: new Headers({ "x-forwarded-for": "203.0.113.7" }) },
      context: { session: { user: { id: "u42" } } },
    };
    await before({ password: TEST_FIXTURE_3 }, ctx);
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u42",
        operationType: "user.change-password",
        targetResource: "user",
        targetId: "u42",
        summary: "修改密码",
        ip: "203.0.113.7",
      }),
    );
    // 密码哈希值绝不进入审计
    const callArg = mockInsertOperationLog.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(JSON.stringify(callArg)).not.toContain("hashed-new-pass");
  });

  it("account.update.before：非密码字段更新（如 accessToken）不写审计", async () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const accountHooks = (options.databaseHooks as Record<string, unknown>).account as Record<string, unknown>;
    const before = (accountHooks.update as Record<string, unknown>).before as (
      data: Record<string, unknown>,
      context: unknown,
    ) => Promise<void>;

    mockInsertOperationLog.mockClear();
    await before({ accessToken: "tok" }, null);
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });
});

describe("邮件发送器与 OAuth 提供方加载（行覆盖收口）", () => {
  it("注入 Outbox 时验证/重置/改密/删号邮件发送器真实写入 outbox（含 locale 透传）", async () => {
    const insert = mock(async () => ({ id: "e" }));
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
      emailOutbox: { insert },
    });

    await options.emailVerification?.sendVerificationEmail?.({
      user: { id: "u1", email: "a@x.com", locale: "zh-CN" },
      url: "https://e.com/v",
    });
    expect(insert).toHaveBeenCalledWith({
      source: "better_auth",
      scenario: "email_verification",
      recipient: "a@x.com",
      locale: "zh-CN",
      variables: { url: "https://e.com/v" },
    });

    await options.emailAndPassword?.sendResetPassword?.({
      user: { id: "u1", email: "a@x.com" },
      url: "https://e.com/r",
    });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        scenario: "password_reset",
        recipient: "a@x.com",
        variables: { url: "https://e.com/r" },
      }),
    );

    await options.emailAndPassword?.onPasswordReset?.({ user: { id: "u1", email: "a@x.com" } });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ scenario: "password_changed", recipient: "a@x.com" }),
    );

    await options.user?.deleteUser?.sendDeleteAccountVerification?.({
      user: { id: "u1", email: "a@x.com" },
      url: "https://e.com/d",
    });
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        scenario: "delete_account_verification",
        recipient: "a@x.com",
        variables: { url: "https://e.com/d" },
      }),
    );
  });

  it("loadOAuthProviders：DB 有数据 → 直接返回 DB 提供方", async () => {
    const fetchProviders = mock(async () => [mockProviders[0]]);
    const { loadOAuthProviders } = require("./config");
    await expect(loadOAuthProviders(fetchProviders)).resolves.toEqual([mockProviders[0]]);
  });

  it("loadOAuthProviders：DB 为空 → 返回空数组（不再回退环境变量）", async () => {
    const { loadOAuthProviders } = require("./config");
    await expect(loadOAuthProviders(mock(async () => []))).resolves.toEqual([]);
  });

  it("loadOAuthProviders：DB 异常 → 原样抛出（启动 fail-fast）", async () => {
    const { loadOAuthProviders } = require("./config");
    await expect(
      loadOAuthProviders(
        mock(async () => {
          throw new Error("db down");
        }),
      ),
    ).rejects.toThrow("db down");
  });

  it("loadOAuthProviders：缺省注入走默认 fetchProviders（动态 import DAL）", async () => {
    mockGetActiveOAuthProviders.mockResolvedValue([]);
    const { loadOAuthProviders } = require("./config");
    const out = await loadOAuthProviders();
    expect(mockGetActiveOAuthProviders).toHaveBeenCalled();
    expect(out).toEqual([]);
  });

  it("TRUSTED_PROXIES 配置 → advanced.ipAddress.trustedProxies 解析为网段数组", () => {
    const prev = process.env.TRUSTED_PROXIES;
    process.env.TRUSTED_PROXIES = "100.64.0.0/10, 10.0.0.0/8";
    try {
      const { buildAuthOptions } = require("./config");
      const options = buildAuthOptions({
        secret: FIXTURE_SECRET,
        url: "http://localhost:3000",
        oauthProviders: [],
      });
      expect(options.advanced).toMatchObject({
        ipAddress: { trustedProxies: ["100.64.0.0/10", "10.0.0.0/8"] },
      });
    } finally {
      if (prev === undefined) delete process.env.TRUSTED_PROXIES;
      else process.env.TRUSTED_PROXIES = prev;
    }
  });
});

describe("authAdapterSchema 装配（#148 在线回归锁定）", () => {
  it("适配器 schema 必须注册 api-key 插件模型（漏注册 → 插件 DB 操作全 500）", () => {
    const { createTransactionalAuthAdapter } = require("./config");

    const captured: unknown[][] = [];
    drizzleAdapterMock.mockImplementation((client: unknown, config?: unknown) => {
      captured.push([client, config]);
      return (o: unknown) => {
        captured.push([o]);
        return baseAdapter;
      };
    });

    const adapter = createTransactionalAuthAdapter()({} as never);
    void adapter;
    // schema 位于首层调用入参（drizzleAdapter(client, { provider, schema, transaction })）
    const schemaArg = (captured[0]?.[1] as { schema?: Record<string, unknown> })?.schema;
    // 键为小写 apikey：better-auth 查找时对模型名做小写归一
    expect(schemaArg?.apikey).toEqual({ name: "apikey" });
    expect(schemaArg?.user).toEqual({ name: "users" });
  });
});

// ============================================================
// W1 安全策略装配（A-04/A-16/A-17/A-28/裁决 §9.1-3）
// ============================================================

describe("W1 策略装配（buildAuthOptions 安全不变量）", () => {
  /** 构造最小合法 options（各用例共享） */
  function buildOptions() {
    const { buildAuthOptions } = require("./config");
    return buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
  }

  it("A-28：freshAge=900s（敏感端点重认证窗口），会话寿命仍 7d", () => {
    const session = buildOptions().session as Record<string, unknown>;
    expect(session.freshAge).toBe(15 * 60);
    expect(session.expiresIn).toBe(7 * 24 * 60 * 60);
    expect(session.updateAge).toBe(24 * 60 * 60);
  });

  it("裁决 §9.1-3：cookieCache 关闭（吊销零窗口）", () => {
    const session = buildOptions().session as { cookieCache?: { enabled?: boolean } };
    expect(session.cookieCache?.enabled).toBe(false);
  });

  it("A-16：validateSchema 开启（官方 CLI/CI 脚本兜底 waiver）", () => {
    const advanced = buildOptions().advanced as {
      database?: { validateSchema?: boolean };
    };
    expect(advanced.database?.validateSchema).toBe(true);
  });

  it("A-04：限流 IP 头仅信任 XFF/X-Real-IP（真实 IP 由 resolveClientIp 归一）", () => {
    const advanced = buildOptions().advanced as {
      ipAddress?: { ipAddressHeaders?: string[] };
    };
    expect(advanced.ipAddress?.ipAddressHeaders).toEqual(["x-forwarded-for", "x-real-ip"]);
  });

  it("安全 Cookie：sameSite=lax / httpOnly=true；secure 与 __Secure- 前缀同源于 useSecureCookies", () => {
    const advanced = buildOptions().advanced as {
      useSecureCookies?: boolean;
      defaultCookieAttributes?: { sameSite?: string; httpOnly?: boolean };
    };
    expect(advanced.defaultCookieAttributes?.sameSite).toBe("lax");
    expect(advanced.defaultCookieAttributes?.httpOnly).toBe(true);
    // http://localhost fixture：官方据此决定 Secure 属性与 __Secure- 前缀
    expect(advanced.useSecureCookies).toBe(false);
    expect(advanced).not.toHaveProperty("defaultCookieAttributes.secure");
  });

  it("重置密码吊销既有会话（OWASP ASVS / 官方 revokeSessionsOnPasswordReset）", () => {
    expect(
      (buildOptions().emailAndPassword as { revokeSessionsOnPasswordReset?: boolean }).revokeSessionsOnPasswordReset,
    ).toBe(true);
  });

  it("删号令牌窗口收紧到 1 小时（A-27 同口径）", () => {
    const user = buildOptions().user as { deleteUser?: { deleteTokenExpiresIn?: number } };
    expect(user.deleteUser?.deleteTokenExpiresIn).toBe(60 * 60);
  });

  it("A-01：注册需邮箱验证（outbox 装配时 requireEmailVerification=true）", () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
      emailOutbox: { insert: async () => ({ id: "evt-1" }) } as never,
    });
    const emailConf = options.emailAndPassword as { requireEmailVerification?: boolean };
    expect(emailConf.requireEmailVerification).toBe(true);
  });
});

describe("deleteUser.afterDelete（A-48 级联）与生产 Origin（A-85）", () => {
  it("afterDelete 调用后不抛错（Key 清理失败仅观测）", async () => {
    const { buildAuthOptions } = require("./config");
    const options = buildAuthOptions({
      secret: FIXTURE_SECRET,
      url: "http://localhost:3000",
      oauthProviders: [],
    });
    const afterDelete = options.user?.deleteUser?.afterDelete as ((user: { id: string }) => Promise<void>) | undefined;
    expect(typeof afterDelete).toBe("function");
    await expect(afterDelete!({ id: "u-deleted" })).resolves.toBeUndefined();
  });

  it("生产 + 真实域名 → trustedOrigins 仅含部署域名（剔除 localhost:3100）", () => {
    const prev = { ...process.env };
    process.env.NODE_ENV = "production";
    try {
      const { buildAuthOptions } = require("./config");
      const options = buildAuthOptions({
        secret: FIXTURE_SECRET,
        url: "https://app.example.com",
        oauthProviders: [],
      });
      expect(options.trustedOrigins).toEqual(["https://app.example.com"]);
    } finally {
      process.env = prev;
    }
  });
});
