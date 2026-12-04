/**
 * Email oRPC Procedure 测试。
 *
 * 覆盖：未登录 401 / 非管理员 403、list 日期序列化、get 未命中 404、
 * create/update 字段透传、setActive（含 null 停用）、testSend 的启用态前置
 * （停用 → CONFLICT「请先启用」）、稳定错误码映射与 delete 冲突映射。
 */
import { mockHasPermission } from "@/server/testing/mock-has-permission";

mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => false,
}));
import { beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["smtp-secret"].join("");

mock.module("server-only", () => ({}));

const mockGetSession = mock(async (): Promise<{ user: unknown }> => ({ user: null }));
const mockWrappedGetSession = async (input: { returnHeaders?: boolean }) => {
  const payload = await mockGetSession(input);
  return input.returnHeaders ? { headers: new Headers(), response: payload } : payload;
};
mock.module("@/lib/auth", () => ({
  auth: { api: { getSession: mockWrappedGetSession } },
}));

mock.module("@/lib/auth/session-user", () => ({
  getUserRole: (user: { role?: string }) => user.role ?? null,
}));

// 写路径会重建认证实例并清理可投递能力缓存；单测替换为纯桩
mock.module("@/lib/auth/instance-invalidate", () => ({
  invalidateAuthInstanceCache: mock(() => {}),
}));
mock.module("@/lib/auth/capabilities", () => ({
  invalidateEmailDeliveryReadyCache: mock(() => {}),
}));

mock.module("@/server/middlewares/rate-limit", () => ({
  checkRateLimit: async () => {},
  checkSensitiveRateLimit: () => {},
}));

// requirePermission 以 DB 实时 profile 判定角色/禁用；单测替换为「当前用例角色」
let currentRole = "admin";
const mockGetProfile = mock(async (userId: string) => ({
  id: userId,
  email: "admin@example.com",
  name: "Admin",
  role: currentRole,
  banned: false,
}));
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

const mockRecordAuditEvent = mock(async () => {});
mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: mockRecordAuditEvent,
  insertOperationLog: mock(async () => {}),
}));

const listEmailProviders = mock(async () => []);
const getEmailProvider = mock();
const createEmailProvider = mock();
const updateEmailProvider = mock();
const setActiveEmailProvider = mock(async () => null);
const deleteEmailProvider = mock(async () => {});
const getEmailProviderConnection = mock(async () => null);
// 共享模块 mock 保持与真实导出同形（Bun mock.module 为进程级注册表）
mock.module("@/data/email", () => ({
  listEmailProviders,
  getEmailProvider,
  createEmailProvider,
  updateEmailProvider,
  setActiveEmailProvider,
  deleteEmailProvider,
  getEmailProviderConnection,
}));

const getSetting = mock(async () => "社区守望");
mock.module("@/data/system-settings", () => ({ getSetting }));

// 测试发送的网关额度：默认账号未接入（no-op）
const getGatewayRouteForProvider = mock(async (): Promise<unknown> => null);
const reserveGatewayQuota = mock(async (): Promise<string | null> => null);
const confirmGatewayQuota = mock(async () => {});
const releaseGatewayQuota = mock(async () => {});
mock.module("@/data/email-gateway", () => ({ getGatewayRouteForProvider }));
mock.module("@/data/email-gateway-usage", () => ({
  reserveGatewayQuota,
  confirmGatewayQuota,
  releaseGatewayQuota,
}));
mock.module("@/lib/email/gateway-time", () => ({
  formatGatewayUsageDate: () => "2026-12-03",
  isValidTimeZone: () => true,
  GATEWAY_TIMEZONES: ["UTC"],
}));

const renderEmailTemplate = mock(async () => ({ html: "<p>test</p>", text: "test" }));
mock.module("@/lib/email/templates", () => ({ renderEmailTemplate }));

const sendSmtpMail = mock(async () => ({ messageId: "<msg-1@example.com>" }));
mock.module("@/lib/email/smtp", () => ({ sendSmtpMail }));

const { call } = await import("@orpc/server");
const { email } = await import("./email");

/** 供应商 DTO（DAL 形状：Date） */
const providerDto = {
  id: "p1",
  sourceId: "better_auth" as const,
  name: "阿里云邮件推送",
  host: "smtpdm.aliyun.com",
  port: 465,
  secure: true,
  username: "support@mail.example.com",
  fromAddress: "support@mail.example.com",
  fromName: "社区守望",
  replyTo: null,
  maxRetries: 5,
  enabled: true,
  gatewayPriority: 1,
  passwordConfigured: true,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

/** 发送连接（DAL 形状：解密后密码） */
const connectionDto = {
  host: "smtpdm.aliyun.com",
  port: 465,
  secure: true,
  username: "support@mail.example.com",
  password: TEST_FIXTURE_1,
  fromAddress: "support@mail.example.com",
  fromName: "社区守望",
  replyTo: null,
};

/** 构造调用上下文 */
function mkContext(role: string | null) {
  return {
    headers: new Headers(),
    user: role ? { id: "u1", email: "admin@example.com", name: "Admin", role } : null,
    authType: (role ? "session" : "none") as "session" | "none",
    requestId: "req-1",
    ip: "127.0.0.1",
  };
}

async function callProc(proc: unknown, input: unknown, role: string | null) {
  currentRole = role ?? "normal-user";
  return call(proc as Parameters<typeof call>[0], input as never, {
    context: mkContext(role),
    path: ["email", "proc"],
  });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockGetSession.mockResolvedValue({ user: null });
  mockHasPermission.mockReset();
  mockHasPermission.mockImplementation(async (role: string) => role === "admin");
  mockRecordAuditEvent.mockClear();
  listEmailProviders.mockReset();
  listEmailProviders.mockResolvedValue([]);
  getEmailProvider.mockReset();
  createEmailProvider.mockReset();
  updateEmailProvider.mockReset();
  setActiveEmailProvider.mockReset();
  setActiveEmailProvider.mockResolvedValue(null);
  deleteEmailProvider.mockReset();
  deleteEmailProvider.mockResolvedValue(undefined);
  getEmailProviderConnection.mockReset();
  getEmailProviderConnection.mockResolvedValue(null);
  getSetting.mockReset();
  getSetting.mockResolvedValue("社区守望");
  renderEmailTemplate.mockReset();
  renderEmailTemplate.mockResolvedValue({ html: "<p>test</p>", text: "test" });
  sendSmtpMail.mockReset();
  sendSmtpMail.mockResolvedValue({ messageId: "<msg-1@example.com>" });
  getGatewayRouteForProvider.mockReset();
  getGatewayRouteForProvider.mockResolvedValue(null);
  reserveGatewayQuota.mockReset();
  reserveGatewayQuota.mockResolvedValue(null);
  confirmGatewayQuota.mockReset();
  confirmGatewayQuota.mockResolvedValue(undefined);
  releaseGatewayQuota.mockReset();
  releaseGatewayQuota.mockResolvedValue(undefined);
});

describe("认证与权限", () => {
  it("未登录 → 401", async () => {
    await expect(callProc(email.list, undefined, null)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("普通用户（无 system.view）→ 403", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "normal-user" } });
    await expect(callProc(email.list, undefined, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("普通用户写操作 → 403 且不触达 DAL", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "normal-user" } });
    await expect(callProc(email.delete, { id: "p1" }, "normal-user")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(deleteEmailProvider).not.toHaveBeenCalled();
  });
});

describe("list / get", () => {
  it("list 序列化日期并返回 items", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    listEmailProviders.mockResolvedValue([providerDto]);
    const output = await callProc(email.list, undefined, "admin");
    expect(output.items[0]).toMatchObject({ id: "p1", createdAt: "2026-01-01T00:00:00.000Z" });
  });

  it("get 未命中 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(null);
    await expect(callProc(email.get, { id: "missing" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("get 命中返回详情", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    const output = await callProc(email.get, { id: "p1" }, "admin");
    expect(output.provider.id).toBe("p1");
  });
});

describe("create / update", () => {
  const createInput = {
    sourceId: "better_auth" as const,
    name: "SMTP",
    host: "smtp.example.com",
    port: 465,
    secure: true,
    username: "u",
    password: TEST_FIXTURE_1,
    fromAddress: "noreply@example.com",
    fromName: "App",
  };

  it("create 透传字段（replyTo 缺省为 null）并写审计", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    createEmailProvider.mockResolvedValue(providerDto);
    const output = await callProc(email.create, createInput, "admin");
    expect(createEmailProvider).toHaveBeenCalledWith({
      ...createInput,
      replyTo: null,
      maxRetries: 5,
    });
    expect(output.provider).toMatchObject({ id: "p1", passwordConfigured: true });
    expect(output.provider).not.toHaveProperty("password");
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "success",
        resource: "email",
        summary: expect.stringContaining("SMTP"),
      }),
    );
  });

  it("update 去掉 id 后透传变更字段（空密码保持旧密文）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    updateEmailProvider.mockResolvedValue(providerDto);
    await callProc(email.update, { id: "p1", name: "改名", password: "" }, "admin");
    const [id, updates] = updateEmailProvider.mock.calls[0] as [string, Record<string, unknown>];
    expect(id).toBe("p1");
    expect(updates).not.toHaveProperty("id");
    expect(updates.name).toBe("改名");
    expect(updates.password).toBeUndefined();
  });
});

describe("setActive / delete", () => {
  it("setActive 切换生效服务", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    await expect(callProc(email.setActive, { id: "p1" }, "admin")).resolves.toEqual({ ok: true });
    expect(setActiveEmailProvider).toHaveBeenCalledWith("p1");
  });

  it("setActive id=null 已废弃；目标不存在 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    setActiveEmailProvider.mockRejectedValueOnce(new Error("CONFLICT"));
    await expect(callProc(email.setActive, { id: null }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
    });

    setActiveEmailProvider.mockRejectedValue(new Error("EMAIL_PROVIDER_NOT_FOUND"));
    await expect(callProc(email.setActive, { id: "missing" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("delete 成功返回 ok 并写审计", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    await expect(callProc(email.delete, { id: "p1" }, "admin")).resolves.toBeUndefined();
    expect(deleteEmailProvider).toHaveBeenCalledWith("p1");
    expect(mockRecordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ status: "success", targetId: "p1" }));
  });

  it("delete 生效中服务 → CONFLICT（须先停用）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    deleteEmailProvider.mockRejectedValue(new Error("CONFLICT"));
    await expect(callProc(email.delete, { id: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "已接入邮件网关的 SMTP 服务须先在网关取消勾选",
    });
  });

  it("delete 记录不存在 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    deleteEmailProvider.mockRejectedValue(new Error("EMAIL_PROVIDER_NOT_FOUND"));
    await expect(callProc(email.delete, { id: "missing" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("testSend", () => {
  it("已启用服务 → 真实 SMTP 调用并返回 messageId（收件人缺省为管理员会话邮箱）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);

    const output = await callProc(email.testSend, { providerId: "p1" }, "admin");
    expect(output).toEqual({ ok: true, accepted: true, messageId: "<msg-1@example.com>" });
    expect(sendSmtpMail).toHaveBeenCalledWith(
      expect.objectContaining({ host: providerDto.host, password: TEST_FIXTURE_1 }),
      expect.objectContaining({ to: "a@b.c", subject: "社区守望 SMTP test" }),
    );
    expect(renderEmailTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ scenario: "email_verification", recipient: "a@b.c" }),
    );
  });

  it("显式 to 覆盖收件人（受控邮箱自检）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);

    await callProc(email.testSend, { providerId: "p1", to: "ops@example.com" }, "admin");
    expect(sendSmtpMail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ to: "ops@example.com" }));
  });

  it("账号无启用概念：enabled=false 仍可测试发送", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue({ ...providerDto, enabled: false });
    getEmailProviderConnection.mockResolvedValue(connectionDto);

    const output = await callProc(email.testSend, { providerId: "p1" }, "admin");
    expect(output).toEqual({ ok: true, accepted: true, messageId: "<msg-1@example.com>" });
    expect(sendSmtpMail).toHaveBeenCalled();
  });

  it("服务不存在 → NOT_FOUND", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(null);
    await expect(callProc(email.testSend, { providerId: "missing" }, "admin")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("SMTP 失败 → CONFLICT，message 为稳定错误码", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);
    sendSmtpMail.mockRejectedValue(new Error("SMTP_AUTH_FAILED"));

    await expect(callProc(email.testSend, { providerId: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "SMTP_AUTH_FAILED",
    });
  });

  it("凭据解密失败 → CONFLICT EMAIL_CREDENTIAL_DECRYPT_FAILED（不触达 SMTP）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockRejectedValueOnce(new Error("EMAIL_CREDENTIAL_DECRYPT_FAILED"));

    await expect(callProc(email.testSend, { providerId: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "EMAIL_CREDENTIAL_DECRYPT_FAILED",
    });
    expect(sendSmtpMail).not.toHaveBeenCalled();
  });

  it("未知异常塌缩为 EMAIL_OPERATION_FAILED（不泄露原文）", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);
    sendSmtpMail.mockRejectedValue(new Error("550 rejected password=smtp-secret"));

    await expect(callProc(email.testSend, { providerId: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "EMAIL_OPERATION_FAILED",
    });
  });

  it("额度耗尽 → CONFLICT DAILY_QUOTA_EXHAUSTED，不渲染不发送", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);
    getGatewayRouteForProvider.mockResolvedValue({
      providerId: "p1",
      gatewayId: "default",
      timezone: "UTC",
      dailyLimit: 1,
    });
    reserveGatewayQuota.mockResolvedValueOnce(null);

    await expect(callProc(email.testSend, { providerId: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "DAILY_QUOTA_EXHAUSTED",
    });
    expect(renderEmailTemplate).not.toHaveBeenCalled();
    expect(sendSmtpMail).not.toHaveBeenCalled();
  });

  it("成功发送确认额度；确认失败不影响成功结果", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);
    getGatewayRouteForProvider.mockResolvedValue({
      providerId: "p1",
      gatewayId: "default",
      timezone: "UTC",
      dailyLimit: 1,
    });
    reserveGatewayQuota.mockResolvedValueOnce("r1");
    confirmGatewayQuota.mockRejectedValueOnce(new Error("db down"));

    const output = await callProc(email.testSend, { providerId: "p1" }, "admin");
    expect(output).toEqual({ ok: true, accepted: true, messageId: "<msg-1@example.com>" });
    expect(confirmGatewayQuota).toHaveBeenCalledWith("r1");
    expect(releaseGatewayQuota).not.toHaveBeenCalled();
  });

  it("SMTP 失败释放额度", async () => {
    mockGetSession.mockResolvedValue({ user: { id: "u1", email: "a@b.c", name: "A", role: "admin" } });
    getEmailProvider.mockResolvedValue(providerDto);
    getEmailProviderConnection.mockResolvedValue(connectionDto);
    getGatewayRouteForProvider.mockResolvedValue({
      providerId: "p1",
      gatewayId: "default",
      timezone: "UTC",
      dailyLimit: 1,
    });
    reserveGatewayQuota.mockResolvedValueOnce("r1");
    sendSmtpMail.mockRejectedValueOnce(new Error("SMTP_SEND_FAILED"));
    releaseGatewayQuota.mockRejectedValueOnce(new Error("db down"));

    await expect(callProc(email.testSend, { providerId: "p1" }, "admin")).rejects.toMatchObject({
      code: "CONFLICT",
      message: "SMTP_SEND_FAILED",
    });
    expect(releaseGatewayQuota).toHaveBeenCalledWith("r1");
    expect(confirmGatewayQuota).not.toHaveBeenCalled();
  });
});
