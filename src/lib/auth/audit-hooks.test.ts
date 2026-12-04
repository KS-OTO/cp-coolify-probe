/**
 * 用户故事：作为系统，我需要让 better-auth 的资料/密码/登录变更全部落审计日志，
 * 且任何客户端途径（官方 UI / oRPC / 直接 API）都无法绕过服务端校验
 * （v2.2 US-5 审计下沉 + S4 目标归属修正 + SEC-9 白名单兜底）。
 *
 * 覆盖（src/lib/auth/audit-hooks.ts，A8 从 config.ts 抽取）：
 * - user.update.before：image/name/bio 校验（SEC-9 不回退）
 * - account.update.before：密码变更审计 targetId 解析（data.userId → body.userId → 操作者）
 * - session.create.after：登录成功审计（补查邮箱、IP 规范化）
 * - hooks.after /sign-in：登录失败审计（成功响应跳过）
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

const TEST_FIXTURE_1 = ["hashed"].join("");

mock.module("server-only", () => ({}));

const mockRecordAuditEvent = mock(async () => {});
const mockInsertLoginLog = mock(async () => {});
const mockObserveAuditWriteFailure = mock(() => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: mockRecordAuditEvent,
  insertLoginLog: mockInsertLoginLog,
  observeAuditWriteFailure: mockObserveAuditWriteFailure,
  AUDIT_SOURCE: {
    AUTH_HOOK: "auth-hook",
    PLUGIN_HOOK: "plugin-hook",
    ORPC: "orpc",
    LEGACY: "legacy",
  },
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

const mockGetUserById = mock(async () => null);
// session.create.after 动态 import 两个模块：audit-logs 已 mock，再 mock users
mock.module("@/data/users", () => ({ getUserById: mockGetUserById }));
// A-37：自助改密成功后清除首登强制改密标记（动态 import users-admin）
const mockSetMustChangePassword = mock(async (_userId: string, _value: boolean) => true);
mock.module("@/data/users-admin", () => ({ setMustChangePassword: mockSetMustChangePassword }));

const { buildUserUpdateAuditHook, buildLoginAuditHook, buildSignInFailureHandler } = await import("./audit-hooks");

const { APIError } = await import("better-auth");

beforeEach(() => {
  mockRecordAuditEvent.mockReset();
  mockInsertLoginLog.mockReset();
  mockGetUserById.mockReset();
  mockSetMustChangePassword.mockReset();
  mockSetMustChangePassword.mockResolvedValue(true);
  mockRecordAuditEvent.mockResolvedValue(undefined);
  mockInsertLoginLog.mockResolvedValue(undefined);
  mockGetUserById.mockResolvedValue({ id: "u1", email: "alice@example.com" });
});

describe("user.update.before（SEC-9 协议/长度白名单）", () => {
  it("合法字段（http 头像 / 正常 name/bio）放行", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    const ok = await hook?.({ id: "u1", name: "Alice", bio: "hi", image: "https://cdn.example.com/a.png" }, {});
    expect(ok).toBe(true);
  });

  it("data:image 一律拒绝（#89：dataURL 经 cookieCache 污染会话 Cookie）", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    const tiny = `data:image/png;base64,${"A".repeat(1000)}`;
    const ok = await hook?.({ id: "u1", image: tiny }, {});
    expect(ok).toBe(false);
  });

  it("站点相对路径头像放行（本地驱动 URL）", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    const ok = await hook?.({ id: "u1", image: "/api/uploads/avatars/u1/AbC123.webp" }, {});
    expect(ok).toBe(true);
  });

  it("协议相对地址（//evil.com）拒绝", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    const ok = await hook?.({ id: "u1", image: "//evil.com/a.png" }, {});
    expect(ok).toBe(false);
  });

  it("非 http(s)/相对路径 协议（javascript:）拒绝", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    const ok = await hook?.({ id: "u1", image: "javascript:alert(1)" }, {});
    expect(ok).toBe(false);
  });

  it("data:image 超长同样拒绝（与小店等价，策略统一）", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    const huge = `data:image/png;base64,${"A".repeat(500_001)}`;
    const ok = await hook?.({ id: "u1", image: huge }, {});
    expect(ok).toBe(false);
  });

  it("bio 超 500 字符拒绝、name 空串拒绝", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    expect(await hook?.({ id: "u1", bio: "x".repeat(501) }, {})).toBe(false);
    expect(await hook?.({ id: "u1", name: "" }, {})).toBe(false);
  });

  it("timezone 空串/超 64 字符拒绝、合法/非字符串放行（isValidTimezone 兜底）", async () => {
    const hook = buildUserUpdateAuditHook().user?.update?.before;
    expect(await hook?.({ id: "u1", timezone: "" }, {})).toBe(false);
    expect(await hook?.({ id: "u1", timezone: "x".repeat(65) }, {})).toBe(false);
    expect(await hook?.({ id: "u1", timezone: "Asia/Shanghai" }, {})).toBe(true);
    expect(await hook?.({ id: "u1", timezone: null }, {})).toBe(true);
  });
});

describe("user.update.after（资料/角色/封禁变更审计）", () => {
  it("写入 user.update 操作日志并解析客户端 IP（含操作者名/角色/来源/请求 ID）", async () => {
    const after = buildUserUpdateAuditHook().user?.update?.after;
    await after?.(
      { id: "u1", name: "Alice", role: "admin" },
      {
        request: {
          headers: new Headers({
            "x-forwarded-for": "203.0.113.7",
            "x-request-id": "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
          }),
        },
        context: { session: { user: { id: "u1", name: "Alice", role: "admin" } } },
      },
    );

    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "user.update",
        resource: "user",
        userId: "u1",
        userName: "Alice",
        actorRole: "admin",
        targetId: "u1",
        summary: "更新资料",
        ip: "203.0.113.7",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        source: "auth-hook",
      }),
    );
  });

  it("无 x-request-id 头 → 生成 UUID 作为请求关联 ID", async () => {
    const after = buildUserUpdateAuditHook().user?.update?.after;
    await after?.({ id: "u1", name: "Alice" }, null);
    const payload = mockRecordAuditEvent.mock.calls[0]?.[0] as { requestId: string };
    expect(payload.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });

  it("登录方式回写（lastLoginMethod）不产生「更新资料」审计", async () => {
    const hook = buildUserUpdateAuditHook();
    const ctx = { request: null, context: { session: { user: { id: "u1" } } } };
    const ok = await hook.user?.update?.before?.({ id: "u1", lastLoginMethod: "email" }, ctx);
    expect(ok).toBe(true);
    await hook.user?.update?.after?.({ id: "u1", lastLoginMethod: "email" }, ctx);
    expect(mockRecordAuditEvent).not.toHaveBeenCalled();
  });

  it("同一 context 的真实资料更新仍审计", async () => {
    const hook = buildUserUpdateAuditHook();
    const ctx = { request: null, context: { session: { user: { id: "u1" } } } };
    await hook.user?.update?.before?.({ id: "u1", name: "Alice" }, ctx);
    await hook.user?.update?.after?.({ id: "u1", name: "Alice" }, ctx);
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("审计写入失败不阻断资料更新（静默）", async () => {
    mockRecordAuditEvent.mockRejectedValue(new Error("db down"));
    const after = buildUserUpdateAuditHook().user?.update?.after;
    await after?.({ id: "u1", name: "Alice" }, null);
  });
});

describe("account.update.before（S4 密码变更审计）", () => {
  function mkContext(body: unknown, operatorId?: string) {
    return {
      request: { headers: new Headers({ "x-forwarded-for": "203.0.113.9" }) },
      context: { session: { user: { id: operatorId ?? "op-1" } } },
      body,
    };
  }

  it("自助改密（operator==target）：targetId 取 data.userId 并写入审计", async () => {
    const hook = buildUserUpdateAuditHook().account?.update?.before;
    // 自助改密：操作者与目标相同（REST change-password 路径）
    await hook?.({ userId: "u1", password: TEST_FIXTURE_1 }, mkContext({}, "u1"));
    // A-37：自助改密成功 → 清除强制改密标记
    expect(mockSetMustChangePassword).toHaveBeenCalledWith("u1", false);

    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        action: "user.change-password",
        targetId: "u1",
      }),
    );
  });

  it("管理员重置（operator≠target）：钩子不写审计（由 adminResetPassword action 覆盖，SEC-02）", async () => {
    const hook = buildUserUpdateAuditHook().account?.update?.before;
    // admin set-password 走 updateMany：data 可能不含 userId，目标在请求体
    await hook?.({ password: TEST_FIXTURE_1 }, mkContext({ userId: "u-target" }, "admin-1"));
    // A-37：管理员重置路径不清标记（不属自助改密；标记由重置事务自行置位）
    expect(mockSetMustChangePassword).not.toHaveBeenCalled();

    expect(mockRecordAuditEvent).not.toHaveBeenCalledWith(expect.objectContaining({ action: "user.change-password" }));
  });

  it("均无目标时兜底操作者本人", async () => {
    const hook = buildUserUpdateAuditHook().account?.update?.before;
    await hook?.({ password: TEST_FIXTURE_1 }, mkContext({}, "self-1"));

    expect(mockRecordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ targetId: "self-1" }));
  });

  it("非密码变更（如更新 access token）不审计", async () => {
    const hook = buildUserUpdateAuditHook().account?.update?.before;
    await hook?.({ accessToken: "x" }, mkContext({}));
    expect(mockRecordAuditEvent).not.toHaveBeenCalled();
  });

  it("审计写入失败不阻断业务（静默）", async () => {
    mockRecordAuditEvent.mockRejectedValue(new Error("db down"));
    const hook = buildUserUpdateAuditHook().account?.update?.before;
    // 不抛错即通过
    await hook?.({ userId: "u1", password: TEST_FIXTURE_1 }, mkContext({}));
  });
});

describe("session.create.after（登录成功审计）", () => {
  it("写入登录日志并补查邮箱、过滤未指定 IP", async () => {
    let auditStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      auditStarted = resolve;
    });
    mockInsertLoginLog.mockImplementation(async () => {
      auditStarted?.();
    });
    const hook = buildLoginAuditHook().session?.create?.after;
    await hook?.({
      userId: "u1",
      ipAddress: "::", // IPv6 未指定地址（本地开发占位）→ 规范化后过滤
      userAgent: "bun-test",
    });
    await started;

    expect(mockInsertLoginLog).toHaveBeenCalledWith({
      userId: "u1",
      email: "alice@example.com",
      ip: undefined,
      userAgent: "bun-test",
      result: "success",
      source: "auth-hook",
    });
  });

  it("审计写入异步调度，不延迟会话创建响应", async () => {
    let startedAudit: (() => void) | undefined;
    let releaseAudit: (() => void) | undefined;
    const auditStarted = new Promise<void>((resolve) => {
      startedAudit = resolve;
    });
    mockInsertLoginLog.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          startedAudit?.();
          releaseAudit = resolve;
        }),
    );
    const hook = buildLoginAuditHook().session?.create?.after;

    expect(await hook?.({ userId: "u1" })).toBeUndefined();
    await auditStarted;
    expect(mockInsertLoginLog).toHaveBeenCalledTimes(1);
    releaseAudit?.();
  });

  it("审计失败不阻断会话创建", async () => {
    mockInsertLoginLog.mockRejectedValue(new Error("db down"));
    const hook = buildLoginAuditHook().session?.create?.after;
    await hook?.({ userId: "u1" });
  });
});

describe("hooks.after /sign-in（登录失败审计）", () => {
  it("错误响应记录失败原因", async () => {
    const handler = buildSignInFailureHandler();
    const ctx = {
      path: "/sign-in/email",
      body: { email: "bob@example.com" },
      request: new Request("http://localhost/api/auth/sign-in/email", {
        headers: {
          "x-forwarded-for": "198.51.100.7",
          "x-request-id": "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        },
      }),
      context: { returned: new APIError(401, { message: "INVALID_EMAIL_OR_PASSWORD" }) },
    };
    const out = await handler(ctx);

    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "bob@example.com",
        result: "error",
        failReason: "INVALID_EMAIL_OR_PASSWORD",
        requestId: "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c",
        source: "auth-hook",
      }),
    );
    // after hook 必须返回对象（dispatch 读取 result.headers/result.response）
    expect(out).toEqual({});
  });

  it("成功响应（含 token）不记录失败", async () => {
    const handler = buildSignInFailureHandler();
    await handler({
      path: "/sign-in/email",
      body: { email: "alice@example.com" },
      request: new Request("http://localhost/api/auth/sign-in/email"),
      context: { returned: { token: "abc", user: {} } },
    });
    expect(mockInsertLoginLog).not.toHaveBeenCalled();
  });

  it("非 /sign-in 路径跳过", async () => {
    const handler = buildSignInFailureHandler();
    await handler({
      path: "/get-session",
      request: new Request("http://localhost/api/auth/get-session"),
      context: { returned: null },
    });
    expect(mockInsertLoginLog).not.toHaveBeenCalled();
  });

  it("body 无邮箱 / returned 无 message → 字段为空仍记录失败", async () => {
    const handler = buildSignInFailureHandler();
    await handler({
      path: "/sign-in/email",
      body: {},
      request: new Request("http://localhost/api/auth/sign-in/email"),
      context: { returned: { statusCode: 400 } },
    });
    expect(mockInsertLoginLog).toHaveBeenCalledWith(
      expect.objectContaining({ email: undefined, failReason: undefined, result: "error" }),
    );
  });
});

// ─── A-34/A-69 通知（emailOutbox 装配时） ───

describe("email_changed / password_changed 通知（A-34/A-35/A-69）", () => {
  const mkOutbox = () => {
    const insert = mock(async () => ({ id: "evt-1" }));
    return { writer: { insert }, insert };
  };

  it("email 变更完成（签名 token）→ 旧邮箱告警 + 新邮箱确认双通知", async () => {
    const prevSecret = process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET = "unit-test-secret-0123456789-abcdef";
    try {
      const { SignJWT } = await import("jose");
      const token = await new SignJWT({
        email: "old@x.test",
        updateTo: "new@x.test",
        requestType: "change-email-verification",
      })
        .setProtectedHeader({ alg: "HS256" })
        .sign(new TextEncoder().encode(process.env.BETTER_AUTH_SECRET));
      const { writer, insert } = mkOutbox();
      const hook = buildUserUpdateAuditHook(writer).user?.update?.before;
      const ok = await hook?.({ id: "u1", email: "new@x.test", locale: "en" }, { query: { token } });
      expect(ok).toBe(true);
      expect(insert).toHaveBeenCalledTimes(2);
      expect(insert.mock.calls[0]?.[0]).toMatchObject({
        scenario: "email_changed",
        recipient: "old@x.test",
        locale: "en",
        variables: { oldEmail: "old@x.test", newEmail: "new@x.test" },
      });
      expect(insert.mock.calls[1]?.[0]).toMatchObject({ recipient: "new@x.test" });
    } finally {
      if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
      else process.env.BETTER_AUTH_SECRET = prevSecret;
    }
  });

  it("无签名 token（直改分支）→ 仅新邮箱一条（oldEmail 空串占位）", async () => {
    const { writer, insert } = mkOutbox();
    const hook = buildUserUpdateAuditHook(writer).user?.update?.before;
    const ok = await hook?.({ id: "u1", email: "solo@x.test" }, {});
    expect(ok).toBe(true);
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0]).toMatchObject({
      scenario: "email_changed",
      recipient: "solo@x.test",
      variables: { oldEmail: "", newEmail: "solo@x.test" },
    });
  });

  it("通知写入抛错 → 校验结果不回退（observe 降级）", async () => {
    const insert = mock(async () => {
      throw new Error("outbox down");
    });
    const hook = buildUserUpdateAuditHook({ insert }).user?.update?.before;
    const ok = await hook?.({ id: "u1", email: "boom@x.test" }, {});
    expect(ok).toBe(true);
  });

  it("非 email 列更新 → 不发通知", async () => {
    const { writer, insert } = mkOutbox();
    const hook = buildUserUpdateAuditHook(writer).user?.update?.before;
    await hook?.({ id: "u1", name: "OnlyName" }, {});
    expect(insert).not.toHaveBeenCalled();
  });

  it("自助改密（operator==target 且有 email）→ password_changed 通知", async () => {
    const { writer, insert } = mkOutbox();
    const before = buildUserUpdateAuditHook(writer).account?.update?.before;
    await before?.(
      { password: TEST_FIXTURE_1 },
      {
        request: { headers: new Headers({ "x-forwarded-for": "203.0.113.77" }) },
        context: { session: { user: { id: "self-1", name: "Self", email: "self@x.test" } } },
        body: {},
      },
    );
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "user.change-password", targetId: "self-1" }),
    );
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0]).toMatchObject({
      scenario: "password_changed",
      recipient: "self@x.test",
    });
  });

  it("管理员路径（operator≠target）→ 审计与通知都不写（W7 覆盖）", async () => {
    const { writer, insert } = mkOutbox();
    const before = buildUserUpdateAuditHook(writer).account?.update?.before;
    mockRecordAuditEvent.mockClear();
    await before?.(
      { password: TEST_FIXTURE_1 },
      {
        request: { headers: new Headers() },
        context: { session: { user: { id: "admin-9", name: "Ad", email: "a@x.test" } } },
        body: { userId: "target-1" },
      },
    );
    expect(mockRecordAuditEvent).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("邮件重置（无会话 operator、data.userId 目标）→ 审计保守写、通知不发", async () => {
    const { writer, insert } = mkOutbox();
    const before = buildUserUpdateAuditHook(writer).account?.update?.before;
    mockRecordAuditEvent.mockClear();
    await before?.({ password: TEST_FIXTURE_1, userId: "reset-1" }, { request: { headers: new Headers() } });
    expect(mockRecordAuditEvent).toHaveBeenCalledTimes(1);
    expect(insert).not.toHaveBeenCalled(); // 去重归 onPasswordReset
  });
});
