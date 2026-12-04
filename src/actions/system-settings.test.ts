/**
 * 系统设置 Server Actions 单元测试（W13-c 薄壳版）
 *
 * 薄壳：真 oRPC 中间件链（authMiddleware → requirePermission → system
 * settings procedure，DAL 经 @/data/system-settings mock），断言结构化
 * 表单映射与 A09 设置页消费契约不变。
 *
 * 验收标准：
 * - 未登录返回 UNAUTHORIZED（读 system.view / 写 system.edit 由 procedure 接管）
 * - 无权限返回 FORBIDDEN
 * - 非法输入返回 VALIDATION_ERROR（必填缺失 / URL 非法 / 数值越界，壳内表单规则）
 * - 读操作返回结构化表单（缺失键回退默认值）
 * - 写操作按扁平化键值表透传 procedure，返回 { ok: true }
 * - 写操作审计由 auditWriteMiddleware 落库（UPDATE / system，含操作人）；
 *   业务失败（next 抛错）不写审计
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { SECURITY_FORM_FIXTURE } from "../../tests/fixtures/system-settings-form";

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
    $context: Promise.resolve({ password: { hash: async () => "mocked-hash" } }),
  },
}));

const mockHasPermission = mock(async () => true);
// users/roles 等 procedure 静态导入这些常量——mock 仅替换 hasPermission 行为，常量透传原模块
const { ADMIN_ONLY_PERMISSIONS, USER_GRANTABLE_PERMISSIONS } = await import("@/lib/auth/permissions");
mock.module("@/lib/auth/permissions", () => ({
  hasPermission: mockHasPermission,
  hasPermissionSync: () => true,
  ADMIN_ONLY_PERMISSIONS,
  USER_GRANTABLE_PERMISSIONS,
}));

// requirePermission 以 DB 实时 profile 判定用户存在/禁用（契约 §8.2）
const mockGetProfile = mock(async () => ({
  banned: false,
  role: "admin",
  email: "admin@example.com",
  name: "管理员",
}));
mock.module("@/data/profile", () => ({ getProfile: mockGetProfile }));

const mockGetAllSettings = mock(async () => ({}) as Record<string, string>);
const mockUpdateSettings = mock(async () => 0);
const mockGetSetting = mock(async () => null as string | null);
mock.module("@/data/system-settings", () => ({
  getAllSettings: mockGetAllSettings,
  getSetting: mockGetSetting,
  updateSettings: mockUpdateSettings,
}));

const mockInsertOperationLog = mock(async () => {});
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

const mockEncrypt = mock(async (plain: string) => `enc:${plain}`);
mock.module("@/lib/email/crypto", () => ({ encryptEmailSecret: mockEncrypt }));

// mock.module 必须先于被 mock 模块加载执行，静态导入会先求值导致拿不到 mock，故必须动态导入
const { adminGetSystemSettings, adminUpdateSiteSettings, adminUpdateSecuritySettings } =
  await import("./system-settings");

/** 站点信息组合法输入 */
const siteForm = {
  siteName: "Open Template",
  siteDescription: "国际化 SaaS 模板",
  siteUrl: "",
  siteLogo: "",
};

/** 安全策略组合法输入（含注册设置与人机验证） */
const securityForm = SECURITY_FORM_FIXTURE;

/** 站点组扁平化后的存储键值表（只含本组键） */
const siteRecord = {
  "site.name": "Open Template",
  "site.description": "国际化 SaaS 模板",
  "site.url": "",
};

/** 安全组扁平化后的存储键值表（只含本组键，不含密钥） */
const securityRecord = {
  "security.2fa_required": "false",
  "security.session_timeout_minutes": "60",
  "security.session_update_age_minutes": "1440",
  "security.session_fresh_minutes": "15",
  "security.max_login_attempts": "5",
  "security.login_window_minutes": "15",
  "security.password_min_length": "8",
  "security.password_max_length": "128",
  "security.password_breach_check": "true",
  "security.require_email_verification": "true",
  "security.allow_change_email": "true",
  "security.allow_delete_account": "true",
  "security.2fa_email_otp_enabled": "true",
  "security.2fa_trusted_device_days": "30",
  "security.2fa_lockout_attempts": "10",
  "security.2fa_lockout_minutes": "15",
  "security.2fa_backup_codes": "10",
  "security.2fa_allow_passwordless": "true",
  "security.captcha.enabled": "false",
  "security.captcha.provider": "cloudflare-turnstile",
  "security.captcha.site_key": "",
  "security.captcha.endpoints": '["/sign-up/email","/sign-in/email","/request-password-reset"]',
  allow_registration: "true",
  registration_identifier: "email",
  "auth.login_methods": '["password"]',
};

/** 取分组审计行（procedure 中间件另写的行不含 metadata.group） */
function groupAuditCalls(group: string) {
  return mockInsertOperationLog.mock.calls
    .map((call) => call[0] as Record<string, unknown>)
    .filter((row) => {
      const metadata = row.metadata as { group?: string } | undefined;
      return metadata?.group === group;
    });
}

beforeEach(() => {
  mockGetSession.mockReset();
  mockHasPermission.mockReset();
  mockGetProfile.mockReset();
  mockGetAllSettings.mockReset();
  mockUpdateSettings.mockReset();
  mockInsertOperationLog.mockReset();
  mockEncrypt.mockReset();

  // 默认：管理员已登录、拥有权限点
  mockGetSession.mockResolvedValue({ user: { id: "admin-1", name: "管理员", role: "admin" } });
  mockHasPermission.mockResolvedValue(true);
  mockGetProfile.mockResolvedValue({
    banned: false,
    role: "admin",
    email: "admin@example.com",
    name: "管理员",
  });
  mockGetAllSettings.mockResolvedValue({});
  mockUpdateSettings.mockResolvedValue(9);
  mockInsertOperationLog.mockResolvedValue(undefined);
  mockEncrypt.mockResolvedValue("enc:captcha-secret");
});

describe("adminGetSystemSettings → serverClient.system.settings.get", () => {
  it("未登录时返回 UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const result = await adminGetSystemSettings();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockGetAllSettings).not.toHaveBeenCalled();
  });

  it("无 system.view 权限返回 FORBIDDEN", async () => {
    mockHasPermission.mockResolvedValue(false);

    const result = await adminGetSystemSettings();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("FORBIDDEN");
    expect(mockGetAllSettings).not.toHaveBeenCalled();
  });

  it("成功时返回结构化表单（空键值表回退全部默认值）", async () => {
    const result = await adminGetSystemSettings();

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      siteName: "",
      siteDescription: "",
      siteUrl: "",
      siteLogo: "",
      securityTwoFactorRequired: false,
      securitySessionTimeoutMinutes: 10080,
      securityMaxLoginAttempts: 5,
    });
    expect(mockGetAllSettings).toHaveBeenCalledTimes(1);
  });

  it("存在键值时映射为结构化表单（布尔/数值解析）", async () => {
    mockGetAllSettings.mockResolvedValue({
      "site.name": "OTB",
      "security.2fa_required": "true",
      "security.session_timeout_minutes": "30",
    });

    const result = await adminGetSystemSettings();

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      siteName: "OTB",
      securityTwoFactorRequired: true,
      securitySessionTimeoutMinutes: 30,
      securityMaxLoginAttempts: 5,
    });
  });

  it("DAL 抛错返回 INTERNAL_ERROR", async () => {
    mockGetAllSettings.mockRejectedValue(new Error("db down"));

    const result = await adminGetSystemSettings();

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
  });
});

describe("adminUpdateSiteSettings（只写站点组）", () => {
  it("未登录返回 UNAUTHORIZED", async () => {
    mockGetSession.mockResolvedValue({ user: null });

    const result = await adminUpdateSiteSettings(siteForm);

    expect(result.error?.code).toBe("UNAUTHORIZED");
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  it("成功时只透传 site.name/description/url 并回传 trim 后的本组值", async () => {
    const result = await adminUpdateSiteSettings({ ...siteForm, siteName: "  OTB  " });

    expect(result.ok).toBe(true);
    expect(result.data).toEqual({ ...siteForm, siteName: "OTB" });
    expect(mockUpdateSettings).toHaveBeenCalledTimes(1);
    expect(mockUpdateSettings).toHaveBeenCalledWith({ ...siteRecord, "site.name": "OTB" }, "admin-1");
    const [record] = mockUpdateSettings.mock.calls[0] as [Record<string, string>];
    expect(Object.keys(record).toSorted()).toEqual(["site.description", "site.name", "site.url"]);
  });

  it("分组审计带 metadata.group=site（与中间件审计解耦）", async () => {
    await adminUpdateSiteSettings(siteForm);

    const rows = groupAuditCalls("site");
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows[0]).toMatchObject({ userId: "admin-1", targetResource: "system", status: "success" });
  });

  it("站点名称为空返回 VALIDATION_ERROR 且不写库", async () => {
    const result = await adminUpdateSiteSettings({ ...siteForm, siteName: "   " });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("VALIDATION_ERROR");
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  it("非法站点地址返回 VALIDATION_ERROR", async () => {
    const result = await adminUpdateSiteSettings({ ...siteForm, siteUrl: "not-a-url" });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("VALIDATION_ERROR");
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  it("DAL 抛错返回 INTERNAL_ERROR 并记录失败审计", async () => {
    mockUpdateSettings.mockRejectedValue(new Error("db down"));

    const result = await adminUpdateSiteSettings(siteForm);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INTERNAL_ERROR");
    expect(mockInsertOperationLog).toHaveBeenCalledWith(expect.objectContaining({ status: "error" }));
  });
});

describe("adminUpdateSecuritySettings（只写安全组）", () => {
  it("成功时只透传安全/注册/人机验证键，secret 不回传", async () => {
    const result = await adminUpdateSecuritySettings(securityForm);

    expect(result.ok).toBe(true);
    expect(result.data).toEqual({
      ...securityForm,
      securityCaptchaSecret: "",
      securityCaptchaSecretConfigured: false,
    });
    expect(mockUpdateSettings).toHaveBeenCalledWith(securityRecord, "admin-1");
    const [record] = mockUpdateSettings.mock.calls[0] as [Record<string, string>];
    expect(Object.keys(record).toSorted()).toEqual(Object.keys(securityRecord).toSorted());
  });

  it("填写 secret 时加密入库且回传恒为空串（仅标记已配置）", async () => {
    mockEncrypt.mockResolvedValue("enc:captcha-secret");

    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securityCaptchaSecret: "plain-secret",
    });

    expect(mockEncrypt).toHaveBeenCalledWith("plain-secret", "captcha:secret");
    const [record] = mockUpdateSettings.mock.calls[0] as [Record<string, string>];
    expect(record["security.captcha.secret_encrypted"]).toBe("enc:captcha-secret");
    expect(result.data).toMatchObject({
      securityCaptchaSecret: "",
      securityCaptchaSecretConfigured: true,
    });
  });

  it("分组审计带 metadata.group=security", async () => {
    await adminUpdateSecuritySettings(securityForm);

    expect(groupAuditCalls("security").length).toBeGreaterThanOrEqual(1);
  });

  it("启用 captcha 但缺 site key / secret 返回 VALIDATION_ERROR", async () => {
    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securityCaptchaEnabled: true,
    });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("VALIDATION_ERROR");
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  it("captcha 密文存在但不可解密 → 拒绝启用并提示重录", async () => {
    mockGetSetting.mockResolvedValueOnce("bad.payload");
    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securityCaptchaEnabled: true,
      securityCaptchaSiteKey: "site-key",
      securityCaptchaSecretConfigured: true,
    });

    expect(result.ok).toBe(false);
    expect(result.error?.message).toContain("密钥不可用");
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  it("会话超时越界返回 VALIDATION_ERROR", async () => {
    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securitySessionTimeoutMinutes: 2,
    });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("VALIDATION_ERROR");
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });
});

describe("组间隔离", () => {
  it("一组写库失败不影响其它组继续保存", async () => {
    mockUpdateSettings.mockRejectedValueOnce(new Error("db down"));

    const failed = await adminUpdateSecuritySettings(securityForm);
    expect(failed.ok).toBe(false);
    expect(failed.error?.code).toBe("INTERNAL_ERROR");

    const siteResult = await adminUpdateSiteSettings(siteForm);
    expect(siteResult.ok).toBe(true);
    expect(mockUpdateSettings).toHaveBeenCalledTimes(2);
  });
});

describe("安全表单跨字段校验", () => {
  it("密码最大长度小于最小长度 → VALIDATION_ERROR", async () => {
    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securityPasswordMinLength: 64,
      securityPasswordMaxLength: 64 - 1,
    });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });

  it("敏感操作新鲜度超过会话有效期 → VALIDATION_ERROR", async () => {
    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securitySessionTimeoutMinutes: 60,
      securitySessionFreshMinutes: 120,
    });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });
});

describe("captcha secret read failure", () => {
  it("读取已存密文失败 → 视为未配置并拒绝启用", async () => {
    mockGetSetting.mockRejectedValueOnce(new Error("db down"));
    const result = await adminUpdateSecuritySettings({
      ...securityForm,
      securityCaptchaEnabled: true,
      securityCaptchaSiteKey: "site-key",
      securityCaptchaSecretConfigured: true,
    });
    expect(result).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });
});
