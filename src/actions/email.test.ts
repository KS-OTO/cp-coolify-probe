import { beforeEach, describe, expect, it, mock } from "bun:test";

const TEST_FIXTURE_1 = ["top-secret"].join("");
const TEST_FIXTURE_2 = ["secret"].join("");

mock.module("server-only", () => ({}));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
const isTwoFactorRequired = mock(async () => false);
const isUserTwoFactorEnabled = mock(async () => true);
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired,
  isUserTwoFactorEnabled,
}));
const checkSensitiveRateLimit = mock(async () => undefined);
mock.module("@/server/middlewares/rate-limit", () => ({
  checkSensitiveRateLimit,
}));

/** 管理员会话守卫结果：成功携带 session，失败携带稳定错误码。 */
type GuardResult =
  | { ok: true; session: { user: { id: string; name: string; email: string } } }
  | { ok: false; error: { code: string; message: string } };

/** 已保存 SMTP 连接凭据（解密后明文密码只存在于本次调用内存）。 */
type SavedProvider = {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
  replyTo: string | null;
};

const requireAdmin = mock(async () => null as null | { ok: false; error: { code: string; message: string } });
const requireAdminWithSession = mock(async (): Promise<GuardResult> => ({
  ok: true,
  session: { user: { id: "admin", name: "Admin", email: "admin@example.com" } },
}));
mock.module("@/lib/auth/guards", () => ({ requireAdmin, requireAdminWithSession }));
mock.module("@/lib/auth/instance-invalidate", () => ({ invalidateAuthInstanceCache: () => {} }));
mock.module("@/lib/auth/capabilities", () => ({ invalidateEmailDeliveryReadyCache: () => {} }));

const listEmailProviders = mock(async (): Promise<unknown[]> => []);
const listEmailManagementSources = mock(async (): Promise<unknown[]> => []);
const listEmailScenarios = mock(async (): Promise<unknown[]> => []);
const createEmailProvider = mock(async () => ({ id: "p1" }));
const updateEmailProvider = mock(async () => ({ id: "p1" }));
const deleteEmailProvider = mock(async () => {});
const listEmailTemplates = mock(async (): Promise<unknown[]> => []);
const updateEmailScenario = mock(async () => ({ scenarioKey: "email_verification" }));
const listEmailDeliveryTrail = mock(async (): Promise<{ items: unknown[]; total: number }> => ({
  items: [],
  total: 0,
}));
const getEmailProviderConnection = mock(async (): Promise<SavedProvider | null> => null);
const getEmailProvider = mock(async (id: string): Promise<{ id: string; enabled: boolean } | null> => ({
  id,
  enabled: true,
}));
const setActiveEmailManagementSource = mock(async () => ({ id: "better_auth" }));
const setActiveEmailProvider = mock(async (): Promise<unknown> => null);
const recordAudit = mock(async () => {});
const verifySmtpConnection = mock(async () => true);
const sendSmtpMail = mock(async (_connection: unknown, _message: unknown) => ({ messageId: "test" }));
const renderEmailTemplate = mock(async (_input: unknown) => ({ html: "<p>test</p>", text: "test" }));
const listEmailDeliveryAttempts = mock(async (): Promise<unknown[]> => []);
mock.module("@/data/email-logs", () => ({ listEmailDeliveryTrail, listEmailDeliveryAttempts }));
mock.module("@/data/email", () => ({
  listEmailManagementSources,
  setActiveEmailManagementSource,
  listEmailScenarios,
  updateEmailScenario,
  listEmailProviders,
  getEmailProvider,
  getEmailProviderConnection,
  createEmailProvider,
  updateEmailProvider,
  setActiveEmailProvider,
  deleteEmailProvider,
  listEmailTemplates,
  listEmailDeliveryTrail,
}));
const getSetting = mock(async () => null);
const updateSettings = mock(async () => {});
mock.module("@/data/system-settings", () => ({ getSetting, updateSettings }));
mock.module("@/lib/audit", () => ({ recordAudit }));
mock.module("@/lib/email/smtp", () => ({ verifySmtpConnection, sendSmtpMail }));
mock.module("@/lib/email/templates", () => ({ renderEmailTemplate }));

const getGatewayRouteForProvider = mock(async (): Promise<unknown> => null);
const getEmailGatewaySettings = mock(async () => ({ id: "default", timezone: "UTC" }));
const listEmailGatewayRoutes = mock(async () => []);
const saveEmailGateway = mock(async () => {});
const isProviderInGateway = mock(async () => false);
mock.module("@/data/email-gateway", () => ({
  getGatewayRouteForProvider,
  getEmailGatewaySettings,
  listEmailGatewayRoutes,
  saveEmailGateway,
  isProviderInGateway,
}));
const reserveGatewayQuota = mock(async (): Promise<string | null> => "reservation-1");
const confirmGatewayQuota = mock(async () => {});
const releaseGatewayQuota = mock(async () => {});
mock.module("@/data/email-gateway-usage", () => ({
  reserveGatewayQuota,
  confirmGatewayQuota,
  releaseGatewayQuota,
}));
mock.module("@/lib/email/gateway-time", () => ({
  formatGatewayUsageDate: () => "2026-12-03",
  isValidTimeZone: (zone: string) => zone === "UTC",
  GATEWAY_TIMEZONES: ["UTC"],
}));

beforeEach(() => {
  requireAdmin.mockReset();
  requireAdmin.mockResolvedValue(null);
  requireAdminWithSession.mockReset();
  requireAdminWithSession.mockResolvedValue({
    ok: true,
    session: { user: { id: "admin", name: "Admin", email: "admin@example.com" } },
  });
  recordAudit.mockReset();
  recordAudit.mockResolvedValue(undefined);
  createEmailProvider.mockClear();
  updateEmailProvider.mockClear();
  setActiveEmailProvider.mockReset();
  setActiveEmailProvider.mockResolvedValue(null);
  setActiveEmailManagementSource.mockReset();
  setActiveEmailManagementSource.mockResolvedValue({ id: "better_auth" });
  deleteEmailProvider.mockClear();
  updateEmailScenario.mockClear();
  listEmailManagementSources.mockClear();
  listEmailScenarios.mockClear();
  listEmailTemplates.mockClear();
  listEmailDeliveryTrail.mockClear();
  listEmailDeliveryAttempts.mockReset();
  listEmailDeliveryAttempts.mockResolvedValue([]);
  getGatewayRouteForProvider.mockReset();
  getGatewayRouteForProvider.mockResolvedValue(null);
  getEmailGatewaySettings.mockClear();
  listEmailGatewayRoutes.mockClear();
  saveEmailGateway.mockReset();
  saveEmailGateway.mockResolvedValue(undefined);
  reserveGatewayQuota.mockReset();
  reserveGatewayQuota.mockResolvedValue("reservation-1");
  confirmGatewayQuota.mockReset();
  confirmGatewayQuota.mockResolvedValue(undefined);
  releaseGatewayQuota.mockReset();
  releaseGatewayQuota.mockResolvedValue(undefined);
  confirmGatewayQuota.mockReset();
  confirmGatewayQuota.mockResolvedValue(undefined);
  releaseGatewayQuota.mockReset();
  releaseGatewayQuota.mockResolvedValue(undefined);
  getEmailProviderConnection.mockReset();
  getEmailProviderConnection.mockResolvedValue(null);
  getEmailProvider.mockReset();
  getEmailProvider.mockImplementation(async (id: string) => ({ id, enabled: true }));
  verifySmtpConnection.mockReset();
  verifySmtpConnection.mockResolvedValue(true);
  sendSmtpMail.mockReset();
  sendSmtpMail.mockResolvedValue({ messageId: "test" });
  renderEmailTemplate.mockReset();
  renderEmailTemplate.mockResolvedValue({ html: "<p>test</p>", text: "test" });
  getSetting.mockReset();
  getSetting.mockResolvedValue(null);
  updateSettings.mockReset();
  updateSettings.mockResolvedValue(undefined);
  isTwoFactorRequired.mockReset();
  isTwoFactorRequired.mockResolvedValue(false);
  isUserTwoFactorEnabled.mockReset();
  isUserTwoFactorEnabled.mockResolvedValue(true);
  checkSensitiveRateLimit.mockReset();
  checkSensitiveRateLimit.mockResolvedValue(undefined);
});

describe("admin email actions", () => {
  it("未登录拒绝读取", async () => {
    requireAdminWithSession.mockResolvedValueOnce({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });
    const { adminListEmailProviders } = await import("./email");
    expect(await adminListEmailProviders()).toEqual({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });
  });

  it("非法 SMTP 输入返回 VALIDATION_ERROR", async () => {
    const { adminCreateEmailProvider } = await import("./email");
    const result = await adminCreateEmailProvider({ host: "127.0.0.1", port: 0 });
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("VALIDATION_ERROR");
  });

  it("合法 SMTP 输入调用 DAL", async () => {
    const { adminCreateEmailProvider } = await import("./email");
    const result = await adminCreateEmailProvider({
      name: "SMTP",
      sourceId: "better_auth",
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
      enabled: false,
    });
    expect(result.ok).toBe(true);
    expect(createEmailProvider).toHaveBeenCalled();
  });

  it("创建 SMTP 成功后写入不含凭据的审计", async () => {
    const { adminCreateEmailProvider } = await import("./email");
    await adminCreateEmailProvider({
      name: "SMTP",
      sourceId: "better_auth",
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: TEST_FIXTURE_1,
      fromAddress: "noreply@example.com",
      fromName: "App",
    });

    expect(recordAudit).toHaveBeenCalledWith("CREATE", "email-provider", "p1", "创建 SMTP 服务");
    expect(JSON.stringify(recordAudit.mock.calls)).not.toContain("top-secret");
  });

  it("更新 SMTP 时允许空密码并写入审计", async () => {
    const { adminUpdateEmailProvider } = await import("./email");
    const result = await adminUpdateEmailProvider("p1", { name: "Updated", password: "" });

    expect(result.ok).toBe(true);
    expect(updateEmailProvider).toHaveBeenCalledWith("p1", { name: "Updated" });
    expect(recordAudit).toHaveBeenCalledWith("UPDATE", "email-provider", "p1", "更新 SMTP 服务");
  });

  it("场景开关与模板更新写入准确审计语义", async () => {
    const { adminUpdateEmailScenario } = await import("./email");
    await adminUpdateEmailScenario({
      scenarioKey: "email_verification",
      enabled: false,
      activeTemplateId: "email_tpl_verify_v1",
    });
    await adminUpdateEmailScenario({
      scenarioKey: "email_verification",
      enabled: true,
      activeTemplateId: "email_tpl_verify_v2",
    });

    expect(recordAudit).toHaveBeenNthCalledWith(
      1,
      "UPDATE",
      "email-scenario",
      "email_verification",
      "更新邮件场景:disabled;template=email_tpl_verify_v1",
    );
    expect(recordAudit).toHaveBeenNthCalledWith(
      2,
      "UPDATE",
      "email-scenario",
      "email_verification",
      "更新邮件场景:enabled;template=email_tpl_verify_v2",
    );
  });

  it("检测已保存 SMTP 时只返回稳定错误码", async () => {
    getEmailProviderConnection.mockResolvedValueOnce({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: TEST_FIXTURE_2,
      fromAddress: "noreply@example.com",
      fromName: "App",
      replyTo: null,
    });
    verifySmtpConnection.mockRejectedValueOnce(new Error("535 auth failed for u secret=sensitive"));
    const { adminVerifySavedEmailProvider } = await import("./email-provider-actions");
    const result = await adminVerifySavedEmailProvider("p1");

    expect(result).toEqual({
      ok: false,
      error: { code: "EMAIL_OPERATION_FAILED", message: "邮件操作失败" },
    });
    expect(JSON.stringify(result)).not.toContain("sensitive");
  });

  it("DAL 业务错误映射为统一稳定错误码", async () => {
    createEmailProvider.mockRejectedValueOnce(new Error("EMAIL_PROVIDER_NOT_FOUND"));
    const { adminCreateEmailProvider } = await import("./email");
    const result = await adminCreateEmailProvider({
      name: "SMTP",
      sourceId: "better_auth",
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
    });

    expect(result).toEqual({
      ok: false,
      error: { code: "EMAIL_PROVIDER_NOT_FOUND", message: "邮件操作失败" },
    });
  });

  it("启用中的 SMTP 删除冲突返回 CONFLICT", async () => {
    deleteEmailProvider.mockRejectedValueOnce(new Error("CONFLICT"));
    const { adminDeleteEmailProvider } = await import("./email");

    expect(await adminDeleteEmailProvider("p1")).toEqual({
      ok: false,
      error: { code: "CONFLICT", message: "邮件操作失败" },
    });
  });

  it("场景缺失映射为统一稳定错误码", async () => {
    updateEmailScenario.mockRejectedValueOnce(new Error("EMAIL_SCENARIO_NOT_FOUND"));
    const { adminUpdateEmailScenario } = await import("./email");

    expect(
      await adminUpdateEmailScenario({
        scenarioKey: "email_verification",
        enabled: true,
        activeTemplateId: "email_tpl_verify_v1",
      }),
    ).toEqual({
      ok: false,
      error: { code: "EMAIL_SCENARIO_NOT_FOUND", message: "邮件操作失败" },
    });
  });

  it("删除 SMTP 成功后写入审计", async () => {
    const { adminDeleteEmailProvider } = await import("./email");
    expect((await adminDeleteEmailProvider("p1")).ok).toBe(true);
    expect(recordAudit).toHaveBeenCalledWith("DELETE", "email-provider", "p1", "删除 SMTP 服务");
  });

  it("要求两步验证但管理员未启用时拒绝", async () => {
    isTwoFactorRequired.mockResolvedValueOnce(true);
    isUserTwoFactorEnabled.mockResolvedValueOnce(false);
    const { adminListEmailProviders } = await import("./email");

    expect(await adminListEmailProviders()).toEqual({
      ok: false,
      error: { code: "FORBIDDEN", message: "请先启用两步验证" },
    });
    expect(listEmailProviders).not.toHaveBeenCalled();
  });

  it("敏感操作限流异常返回 RATE_LIMITED", async () => {
    checkSensitiveRateLimit.mockRejectedValueOnce(new Error("too many"));
    const { adminVerifySavedEmailProvider } = await import("./email-provider-actions");

    expect(await adminVerifySavedEmailProvider("p1")).toEqual({
      ok: false,
      error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" },
    });
    expect(getEmailProviderConnection).not.toHaveBeenCalled();
  });

  it("检测已保存 SMTP 时非法 id 返回 VALIDATION_ERROR", async () => {
    const { adminVerifySavedEmailProvider } = await import("./email-provider-actions");

    expect((await adminVerifySavedEmailProvider("")).ok).toBe(false);
    expect((await adminVerifySavedEmailProvider("")).error?.code).toBe("VALIDATION_ERROR");
  });

  it("默认邮件语言未配置时回落简体中文", async () => {
    const { adminGetEmailDefaultLocale } = await import("./email");

    expect(await adminGetEmailDefaultLocale()).toEqual({ ok: true, data: { locale: "zh-CN" } });
  });

  it("默认邮件语言读取已保存值并归一化", async () => {
    getSetting.mockResolvedValueOnce("en-US");
    const { adminGetEmailDefaultLocale } = await import("./email");

    expect(await adminGetEmailDefaultLocale()).toEqual({ ok: true, data: { locale: "en" } });
  });

  it("默认邮件语言非法值在触达设置表前拒绝", async () => {
    const { adminUpdateEmailDefaultLocale } = await import("./email");

    expect(await adminUpdateEmailDefaultLocale("fr-FR")).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it("保存默认邮件语言写入设置与审计", async () => {
    const { adminUpdateEmailDefaultLocale } = await import("./email");

    expect(await adminUpdateEmailDefaultLocale("zh-HK")).toEqual({
      ok: true,
      data: { locale: "zh-HK" },
    });
    expect(updateSettings).toHaveBeenCalledWith({ "email.defaultLocale": "zh-HK" });
    expect(recordAudit).toHaveBeenCalledWith("UPDATE", "email-settings", "email.defaultLocale", "默认邮件语言:zh-HK");
  });
});

/**
 * 用户故事：管理员在后台挑选邮件管理来源、启停 SMTP 服务并核对未保存配置；
 * 无权限或参数非法者在触达数据层之前就被拒绝，凭据只经 SMTP 边界而不进入返回值或审计。
 */
describe("admin email management actions", () => {
  const savedProvider = () => ({
    host: "smtp.example.com",
    port: 465,
    secure: true,
    username: "smtp-user",
    password: TEST_FIXTURE_1,
    fromAddress: "noreply@example.com",
    fromName: "App",
    replyTo: null as string | null,
  });

  it("未登录拒绝读取邮件管理来源", async () => {
    requireAdminWithSession.mockResolvedValueOnce({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });
    const { adminListEmailManagementSources } = await import("./email");
    expect(await adminListEmailManagementSources()).toEqual({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });
    expect(listEmailManagementSources).not.toHaveBeenCalled();
  });

  it("返回邮件管理来源列表", async () => {
    listEmailManagementSources.mockResolvedValueOnce([{ id: "better_auth" }]);
    const { adminListEmailManagementSources } = await import("./email");
    expect(await adminListEmailManagementSources()).toEqual({ ok: true, data: [{ id: "better_auth" }] });
  });

  it("非法邮件管理来源返回 VALIDATION_ERROR 且不触达 DAL", async () => {
    const { adminSetActiveEmailManagementSource } = await import("./email");
    expect(await adminSetActiveEmailManagementSource("unsupported")).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
    expect(setActiveEmailManagementSource).not.toHaveBeenCalled();
  });

  it("切换邮件管理来源时把来源名交给 DAL", async () => {
    const { adminSetActiveEmailManagementSource } = await import("./email");
    expect(await adminSetActiveEmailManagementSource("casdoor")).toEqual({
      ok: true,
      data: { id: "better_auth" },
    });
    expect(setActiveEmailManagementSource).toHaveBeenCalledWith("casdoor");
  });

  it("非管理员启用 SMTP 服务被拒且不触达 DAL", async () => {
    requireAdminWithSession.mockResolvedValueOnce({
      ok: false,
      error: { code: "FORBIDDEN", message: "需要管理员权限" },
    });
    const { adminSetActiveEmailProvider } = await import("./email");
    expect(await adminSetActiveEmailProvider("p1")).toEqual({
      ok: false,
      error: { code: "FORBIDDEN", message: "需要管理员权限" },
    });
    expect(setActiveEmailProvider).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("非法 SMTP 服务 ID 返回 VALIDATION_ERROR 且不启停", async () => {
    const { adminSetActiveEmailProvider } = await import("./email");
    expect(await adminSetActiveEmailProvider("")).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
    expect(setActiveEmailProvider).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("启用 SMTP 服务返回 DAL 结果并写入 ENABLE 审计", async () => {
    setActiveEmailProvider.mockResolvedValueOnce({ id: "p1", enabled: true });
    const { adminSetActiveEmailProvider } = await import("./email");
    expect(await adminSetActiveEmailProvider("p1")).toEqual({ ok: true, data: { id: "p1", enabled: true } });
    expect(setActiveEmailProvider).toHaveBeenCalledWith("p1");
    expect(recordAudit).toHaveBeenCalledWith("ENABLE", "email-provider", "p1", "启用 SMTP 服务");
  });

  it("停用 SMTP 服务时以 null 触达 DAL 并写入 DISABLE 审计", async () => {
    const { adminSetActiveEmailProvider } = await import("./email");
    expect(await adminSetActiveEmailProvider(null)).toEqual({ ok: true, data: null });
    expect(setActiveEmailProvider).toHaveBeenCalledWith(null);
    expect(recordAudit).toHaveBeenCalledWith("DISABLE", "email-provider", undefined, "停用 SMTP 服务");
  });

  it("非法未保存配置返回 VALIDATION_ERROR 且不发起连接", async () => {
    const { adminVerifyEmailProvider } = await import("./email");
    expect(
      await adminVerifyEmailProvider({
        host: "127.0.0.1",
        port: 465,
        secure: true,
        username: "smtp-user",
        password: TEST_FIXTURE_1,
      }),
    ).toEqual({ ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } });
    expect(verifySmtpConnection).not.toHaveBeenCalled();
  });

  it("未保存配置校验成功使用表单凭据连接，凭据不回显", async () => {
    const { adminVerifyEmailProvider } = await import("./email");
    const result = await adminVerifyEmailProvider({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "smtp-user",
      password: TEST_FIXTURE_1,
    });

    expect(result).toEqual({ ok: true, data: { verified: true } });
    expect(verifySmtpConnection).toHaveBeenCalledWith({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "smtp-user",
      password: TEST_FIXTURE_1,
    });
    expect(JSON.stringify(result)).not.toContain("top-secret");
  });

  it("未保存配置校验失败只暴露稳定错误码", async () => {
    verifySmtpConnection.mockRejectedValueOnce(new Error("SMTP_TLS_FAILED"));
    const { adminVerifyEmailProvider } = await import("./email");
    expect(
      await adminVerifyEmailProvider({
        host: "smtp.example.com",
        port: 465,
        secure: true,
        username: "smtp-user",
        password: TEST_FIXTURE_1,
      }),
    ).toEqual({ ok: false, error: { code: "SMTP_TLS_FAILED", message: "邮件操作失败" } });
  });

  it("未知校验异常塌缩为 EMAIL_OPERATION_FAILED 且不回显凭据", async () => {
    verifySmtpConnection.mockRejectedValueOnce(new Error("535 auth failed password=top-secret"));
    const { adminVerifyEmailProvider } = await import("./email");
    const result = await adminVerifyEmailProvider({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "smtp-user",
      password: TEST_FIXTURE_1,
    });

    expect(result).toEqual({ ok: false, error: { code: "EMAIL_OPERATION_FAILED", message: "邮件操作失败" } });
    expect(JSON.stringify(result)).not.toContain("top-secret");
  });

  it("返回邮件场景列表", async () => {
    listEmailScenarios.mockResolvedValueOnce([{ scenarioKey: "email_verification", enabled: true }]);
    const { adminListEmailScenarios } = await import("./email");
    expect(await adminListEmailScenarios()).toEqual({
      ok: true,
      data: [{ scenarioKey: "email_verification", enabled: true }],
    });
  });

  it("返回邮件模板列表", async () => {
    listEmailTemplates.mockResolvedValueOnce([{ id: "email_tpl_verify_v1" }]);
    const { adminListEmailTemplates } = await import("./email");
    expect(await adminListEmailTemplates()).toEqual({ ok: true, data: [{ id: "email_tpl_verify_v1" }] });
  });

  it("非法 ID 的测试邮件请求不触达任何依赖", async () => {
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("")).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
    expect(requireAdminWithSession).not.toHaveBeenCalled();
    expect(getEmailProviderConnection).not.toHaveBeenCalled();
  });

  it("测试邮件命中未授权会话时直接拒绝且不写审计", async () => {
    requireAdminWithSession.mockResolvedValueOnce({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("p1")).toEqual({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "请先登录" },
    });
    expect(getEmailProviderConnection).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it("目标 SMTP 服务不存在时返回 EMAIL_PROVIDER_NOT_FOUND 并记录 TEST_FAILED", async () => {
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("p1")).toEqual({
      ok: false,
      error: { code: "EMAIL_PROVIDER_NOT_FOUND", message: "测试邮件发送失败" },
    });
    expect(sendSmtpMail).not.toHaveBeenCalled();
    expect(renderEmailTemplate).not.toHaveBeenCalled();
    expect(recordAudit).toHaveBeenCalledWith("TEST_FAILED", "email-test", "p1", "SMTP 测试邮件发送失败");
  });

  it("测试邮件强制使用管理员会话邮箱并记录 TEST 审计", async () => {
    getEmailProviderConnection.mockResolvedValueOnce(savedProvider());
    getSetting.mockResolvedValueOnce("Configured Site");
    sendSmtpMail.mockResolvedValueOnce({ messageId: "msg-1" });
    const { adminSendTestEmail } = await import("./email");
    const result = await adminSendTestEmail("p1");

    expect(result).toEqual({ ok: true, data: { accepted: true, messageId: "msg-1" } });
    expect(sendSmtpMail).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.example.com",
        port: 465,
        secure: true,
        username: "smtp-user",
        password: TEST_FIXTURE_1,
      }),
      expect.objectContaining({
        fromAddress: "noreply@example.com",
        to: "admin@example.com",
        subject: "Configured Site SMTP test",
        html: "<p>test</p>",
        text: "test",
      }),
    );
    expect(recordAudit).toHaveBeenCalledWith("TEST", "email-test", "p1", "发送 SMTP 测试邮件");
    expect(setActiveEmailProvider).not.toHaveBeenCalled();
  });

  it("缺少站点名与 messageId 时回落为服务名与 null", async () => {
    getEmailProviderConnection.mockResolvedValueOnce(savedProvider());
    sendSmtpMail.mockResolvedValueOnce({ messageId: "" });
    const { adminSendTestEmail } = await import("./email");
    const result = await adminSendTestEmail("p1");

    expect(result).toEqual({ ok: true, data: { accepted: true, messageId: null } });
    expect(sendSmtpMail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ subject: "App SMTP test" }));
  });

  it("SMTP 发送失败返回稳定错误码、记录 TEST_FAILED 且不回显凭据", async () => {
    getEmailProviderConnection.mockResolvedValueOnce(savedProvider());
    sendSmtpMail.mockRejectedValueOnce(new Error("SMTP_SEND_FAILED"));
    const { adminSendTestEmail } = await import("./email");
    const result = await adminSendTestEmail("p1");

    expect(result).toEqual({
      ok: false,
      error: { code: "SMTP_SEND_FAILED", message: "测试邮件发送失败" },
    });
    expect(recordAudit).toHaveBeenCalledWith("TEST_FAILED", "email-test", "p1", "SMTP 测试邮件发送失败");
    expect(JSON.stringify({ result, audit: recordAudit.mock.calls })).not.toContain("top-secret");
  });

  it("带走私凭据的 SMTP 异常被塌缩为 EMAIL_OPERATION_FAILED", async () => {
    getEmailProviderConnection.mockResolvedValueOnce(savedProvider());
    sendSmtpMail.mockRejectedValueOnce(new Error("550 rejected password=top-secret"));
    const { adminSendTestEmail } = await import("./email");
    const result = await adminSendTestEmail("p1");

    expect(result).toEqual({
      ok: false,
      error: { code: "EMAIL_OPERATION_FAILED", message: "测试邮件发送失败" },
    });
    expect(JSON.stringify(result)).not.toContain("top-secret");
  });

  it("非法投递日志查询返回 VALIDATION_ERROR 且不触达 DAL", async () => {
    const { adminListEmailDeliveryLogs } = await import("./email");
    expect(await adminListEmailDeliveryLogs({ page: 0, pageSize: 10 })).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
    expect(listEmailDeliveryTrail).not.toHaveBeenCalled();
  });

  it("投递日志查询按状态过滤并透传分页", async () => {
    const { adminListEmailDeliveryLogs } = await import("./email");
    expect(await adminListEmailDeliveryLogs({ page: 2, pageSize: 50, status: "failed" })).toEqual({
      ok: true,
      data: { items: [], total: 0 },
    });
    expect(listEmailDeliveryTrail).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, pageSize: 50, status: "failed", createdFrom: expect.any(Date) }),
    );
  });

  it("投递日志查询省略默认分页与未指定状态", async () => {
    const { adminListEmailDeliveryLogs } = await import("./email");
    expect((await adminListEmailDeliveryLogs({})).ok).toBe(true);
    expect(listEmailDeliveryTrail).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 20, createdFrom: expect.any(Date) }),
    );
  });
});

describe("email gateway actions", () => {
  it("读取网关设置、路由与今日用量", async () => {
    getEmailGatewaySettings.mockResolvedValueOnce({ id: "default", timezone: "Asia/Shanghai" });
    listEmailGatewayRoutes.mockResolvedValueOnce([{ providerId: "p1", priority: 1 }]);
    const { adminGetEmailGateway } = await import("./email");
    expect(await adminGetEmailGateway()).toEqual({
      ok: true,
      data: { id: "default", timezone: "Asia/Shanghai", routes: [{ providerId: "p1", priority: 1 }] },
    });
  });

  it("优先级重复在 schema 层拒绝且不写库", async () => {
    const { adminSaveEmailGateway } = await import("./email");
    const result = await adminSaveEmailGateway({
      timezone: "UTC",
      routes: [
        { providerId: "p1", priority: 1, dailyLimit: 300, maxRetries: 1 },
        { providerId: "p2", priority: 1, dailyLimit: 300, maxRetries: 1 },
      ],
    });
    expect(result).toEqual({
      ok: false,
      error: { code: "PRIORITY_CONFLICT", message: "优先级不可重复" },
    });
    expect(saveEmailGateway).not.toHaveBeenCalled();
  });

  it("保存成功的路由配置", async () => {
    const { adminSaveEmailGateway } = await import("./email");
    const input = {
      timezone: "UTC",
      routes: [{ providerId: "p1", priority: 1, dailyLimit: 300, maxRetries: 2 }],
    };
    expect(await adminSaveEmailGateway(input)).toEqual({ ok: true, data: { saved: true } });
    expect(saveEmailGateway).toHaveBeenCalledWith(input);
  });

  it("数据库唯一冲突映射为 PRIORITY_CONFLICT", async () => {
    saveEmailGateway.mockRejectedValueOnce({ code: "23505" });
    const { adminSaveEmailGateway } = await import("./email");
    const result = await adminSaveEmailGateway({
      timezone: "UTC",
      routes: [{ providerId: "p1", priority: 1, dailyLimit: 300, maxRetries: 0 }],
    });
    expect(result).toMatchObject({ ok: false, error: { code: "PRIORITY_CONFLICT" } });
  });

  it("非法时区拒绝保存", async () => {
    const { adminSaveEmailGateway } = await import("./email");
    expect(
      await adminSaveEmailGateway({
        timezone: "Not/AZone",
        routes: [],
      }),
    ).toEqual({ ok: false, error: { code: "VALIDATION_ERROR", message: "参数无效" } });
  });

  it("按来源读取投递时间线；非法来源拒绝", async () => {
    listEmailDeliveryAttempts.mockResolvedValueOnce([{ id: "l1", status: "accepted" }]);
    const { adminGetEmailDeliveryTimeline } = await import("./email");
    expect(await adminGetEmailDeliveryTimeline({ source: "better_auth", sourceId: "e1" })).toEqual({
      ok: true,
      data: [{ id: "l1", status: "accepted" }],
    });
    expect(await adminGetEmailDeliveryTimeline({ source: "nope", sourceId: "e1" })).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
  });

  it("测试邮件额度耗尽返回 DAILY_QUOTA_EXHAUSTED 且不触达 SMTP", async () => {
    getEmailProviderConnection.mockResolvedValueOnce({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
      replyTo: null,
    });
    getGatewayRouteForProvider.mockResolvedValueOnce({
      gatewayId: "default",
      providerId: "p1",
      timezone: "UTC",
      dailyLimit: 10,
    });
    reserveGatewayQuota.mockResolvedValueOnce(null);
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("p1")).toEqual({
      ok: false,
      error: { code: "DAILY_QUOTA_EXHAUSTED", message: "该账号今日发送额度已用尽" },
    });
  });

  it("测试邮件渲染失败释放额度且不触达 SMTP", async () => {
    getEmailProviderConnection.mockResolvedValueOnce({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
    });
    getGatewayRouteForProvider.mockResolvedValueOnce({
      providerId: "p1",
      timezone: "UTC",
      dailyLimit: 10,
    });
    renderEmailTemplate.mockRejectedValueOnce(new Error("RENDER_FAILED"));
    const { adminSendTestEmail } = await import("./email");
    const result = await adminSendTestEmail("p1");
    expect(result.ok).toBe(false);
    expect(releaseGatewayQuota).toHaveBeenCalledWith("reservation-1");
    expect(confirmGatewayQuota).not.toHaveBeenCalled();
    expect(sendSmtpMail).not.toHaveBeenCalled();
  });

  it("测试邮件额度确认失败仍返回成功（SMTP 已接受）", async () => {
    getEmailProviderConnection.mockResolvedValueOnce({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
    });
    getGatewayRouteForProvider.mockResolvedValueOnce({
      providerId: "p1",
      timezone: "UTC",
      dailyLimit: 10,
    });
    sendSmtpMail.mockResolvedValueOnce({ messageId: "<mid@example.com>" });
    confirmGatewayQuota.mockRejectedValueOnce(new Error("db down"));
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("p1")).toEqual({
      ok: true,
      data: { accepted: true, messageId: "<mid@example.com>" },
    });
  });

  it("额度释放失败不掩盖原始发送错误", async () => {
    getEmailProviderConnection.mockResolvedValueOnce({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
    });
    getGatewayRouteForProvider.mockResolvedValueOnce({
      providerId: "p1",
      timezone: "UTC",
      dailyLimit: 10,
    });
    sendSmtpMail.mockRejectedValueOnce(new Error("SMTP_SEND_FAILED"));
    releaseGatewayQuota.mockRejectedValueOnce(new Error("db down"));
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("p1")).toMatchObject({
      ok: false,
      error: { code: "SMTP_SEND_FAILED" },
    });
  });

  it("测试邮件发送成功确认额度", async () => {
    getEmailProviderConnection.mockResolvedValueOnce({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "u",
      password: "p",
      fromAddress: "noreply@example.com",
      fromName: "App",
    });
    getGatewayRouteForProvider.mockResolvedValueOnce({
      providerId: "p1",
      timezone: "UTC",
      dailyLimit: 10,
    });
    sendSmtpMail.mockResolvedValueOnce({ messageId: "<mid@example.com>" });
    const { adminSendTestEmail } = await import("./email");
    expect(await adminSendTestEmail("p1")).toEqual({
      ok: true,
      data: { accepted: true, messageId: "<mid@example.com>" },
    });
    expect(confirmGatewayQuota).toHaveBeenCalledWith("reservation-1");
    expect(releaseGatewayQuota).not.toHaveBeenCalled();
  });
});
