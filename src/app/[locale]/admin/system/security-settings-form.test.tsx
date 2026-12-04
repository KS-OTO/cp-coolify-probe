/// <reference lib="dom" />

/**
 * 用户故事：作为管理员，我在安全策略组里改开关、填数字、勾选 captcha 生效端点，
 * 每次只回写被操作的字段；注册标识只接受三种合法值；页脚状态由本组 pending/dirty 决定。
 *
 * 验收标准：
 * - 三张卡片按 props 回填安全策略 / captcha / 注册设置
 * - 2FA、captcha、注册开关回写布尔补丁
 * - 数字输入回写 Number 值；端点多选保持追加顺序、移除只删自己
 * - 注册标识 Select 仅接受 email/username/phone
 * - 密钥留空时展示已配置提示；页脚 pending/disabled/error 生效
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { click, queryOrThrow, renderComponent, setValue } from "../../../../../tests/fixtures/react-form-harness";
import { createSelectMock, selectProps } from "../../../../../tests/fixtures/select-stub";

mock.module("@/components/ui/select", createSelectMock);

const ADMIN_SYSTEM_DICT = {
  groupSecurity: "安全策略",
  groupSecurityDescription: "登录与会话安全",
  securityTwoFactorRequired: "强制双因素认证",
  securitySessionTimeout: "会话超时（分钟）",
  securitySessionUpdateAge: "续期窗口",
  securitySessionFresh: "敏感操作新鲜度",
  securityMaxLoginAttempts: "登录尝试上限",
  securityLoginWindow: "登录统计窗口",
  groupPassword: "密码策略",
  groupPasswordDescription: "密码长度与泄露检测",
  passwordMinLength: "最小长度",
  passwordMaxLength: "最大长度",
  passwordBreachCheck: "拒绝已泄露密码",
  groupAccountLifecycle: "账号生命周期",
  groupAccountLifecycleDescription: "依赖邮件投递",
  requireEmailVerification: "要求邮箱验证",
  allowChangeEmail: "允许改邮箱",
  allowDeleteAccount: "允许注销",
  groupTwoFactorPolicy: "两步验证策略",
  groupTwoFactorPolicyDescription: "第二因子与锁定",
  twoFactorEmailOtp: "邮件验证码因子",
  twoFactorTrustedDays: "可信设备天数",
  twoFactorLockoutAttempts: "锁定阈值",
  twoFactorLockoutMinutes: "锁定时长",
  twoFactorBackupCodes: "备用码数量",
  twoFactorAllowPasswordless: "无密码账号管理 2FA",
  groupCaptcha: "人机验证",
  groupCaptchaDescription: "Cloudflare Turnstile",
  captchaEnabled: "启用人机验证",
  captchaEndpointHint: "选择需要验证的端点",
  captchaProvider: "服务商",
  captchaProviderTurnstile: "Cloudflare Turnstile",
  captchaSiteKey: "Site Key",
  captchaSiteKeyPlaceholder: "例如：0x4AAA...",
  captchaSecret: "Secret Key",
  captchaSecretPlaceholder: "填写 Secret Key",
  captchaSecretConfigured: "已配置密钥，留空保持不变",
  groupRegistration: "注册设置",
  groupRegistrationDescription: "控制注册入口",
  registrationAllow: "开放注册",
  registrationAllowHint: "关闭后无法自助注册",
  registrationIdentifier: "注册标识",
  registrationIdentifierEmail: "邮箱",
  registrationIdentifierUsername: "用户名",
  registrationIdentifierHint: "用户登录使用的唯一标识",
  groupLoginMethods: "登录方式",
  groupLoginMethodsDescription: "选择允许的登录方式",
  loginMethodPassword: "邮箱 + 密码",
  loginMethodMagicLink: "邮件魔法链接",
  loginMethodEmailOtp: "邮箱验证码",
  loginMethodAtLeastOneHint: "至少启用一种登录方式",
  captchaEndpointSignUp: "注册（邮箱）",
  captchaEndpointSignIn: "登录（邮箱）",
  captchaEndpointReset: "重置密码",
  captchaEndpointChangePassword: "修改密码",
  captchaEndpointSignInUsername: "登录（用户名）",
  captchaEndpointSignInSocial: "社交登录",
  captchaEndpointSendOtp: "发送验证码",
  captchaEndpointSignInEmailOtp: "邮箱验证码登录",
  captchaEndpointEmailOtpReset: "邮箱验证码重置",
  captchaEndpointPhoneSendOtp: "发送短信验证码",
  captchaEndpointPhoneReset: "短信重置密码",
  captchaEndpointPhoneSignIn: "手机号登录",
  save: "保存",
  saving: "保存中...",
};

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => (key === "admin-system" ? ADMIN_SYSTEM_DICT : {}),
}));

const { SecuritySettingsForm } = await import("./security-settings-form");
type SecurityFormProps = React.ComponentProps<typeof SecuritySettingsForm>;
type SecurityValues = SecurityFormProps["values"];

const BASE_VALUES: SecurityValues = {
  securityTwoFactorRequired: true,
  securitySessionTimeoutMinutes: 30,
  securitySessionUpdateAgeMinutes: 1440,
  securitySessionFreshMinutes: 15,
  securityMaxLoginAttempts: 5,
  securityLoginWindowMinutes: 15,
  securityPasswordMinLength: 8,
  securityPasswordMaxLength: 128,
  securityPasswordBreachCheck: true,
  securityRequireEmailVerification: true,
  securityAllowChangeEmail: true,
  securityAllowDeleteAccount: true,
  securityTwoFactorEmailOtpEnabled: true,
  securityTwoFactorTrustedDeviceDays: 30,
  securityTwoFactorLockoutAttempts: 10,
  securityTwoFactorLockoutMinutes: 15,
  securityTwoFactorBackupCodes: 10,
  securityTwoFactorAllowPasswordless: true,
  allowRegistration: false,
  registrationIdentifier: "email",
  loginMethods: ["password"],
  securityCaptchaEnabled: true,
  securityCaptchaProvider: "cloudflare-turnstile",
  securityCaptchaSiteKey: "site-key-123",
  securityCaptchaSecret: "",
  securityCaptchaSecretConfigured: true,
  securityCaptchaEndpoints: ["/sign-up/email"],
};

const onSubmit = mock(() => {});
const onChange = mock(() => {});

function renderSecurityForm(overrides: Partial<SecurityFormProps> = {}) {
  return renderComponent(
    React.createElement(SecuritySettingsForm, {
      values: BASE_VALUES,
      disabled: false,
      pending: false,
      dirty: false,
      error: null,
      onSubmit,
      onChange,
      ...overrides,
    }),
  );
}

/** 按当前 value 找到被桩住的 Select，返回其 onValueChange */
function selectByValue(value: string) {
  const props = selectProps.find((item) => item.value === value);
  if (!props) throw new Error(`未找到 value=${value} 的 Select`);
  return props;
}

beforeEach(() => {
  onSubmit.mockClear();
  onChange.mockClear();
  selectProps.length = 0;
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("SecuritySettingsForm（安全策略组）", () => {
  it("按 props 回填三张卡片与受控控件", () => {
    const { container, unmount } = renderSecurityForm();

    expect(container.querySelector("[data-testid='settings-form-security']")).not.toBeNull();
    expect(container.textContent).toContain("安全策略");
    expect(container.textContent).toContain("人机验证");
    expect(container.textContent).toContain("注册设置");

    const twoFactor = queryOrThrow<HTMLButtonElement>(container, "#setting-security-2fa");
    expect(twoFactor.getAttribute("role")).toBe("switch");
    expect(twoFactor.getAttribute("aria-checked")).toBe("true");
    expect(queryOrThrow<HTMLElement>(container, "#setting-captcha-enabled").getAttribute("aria-checked")).toBe("true");
    expect(queryOrThrow<HTMLElement>(container, "#setting-registration").getAttribute("aria-checked")).toBe("false");

    expect(queryOrThrow<HTMLInputElement>(container, "#setting-session-timeout").value).toBe("30");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-session-timeout").min).toBe("5");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-session-timeout").max).toBe("43200");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-max-login-attempts").value).toBe("5");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-max-login-attempts").max).toBe("100");
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-session-update-age").value).toBe("1440");
    expect(queryOrThrow<HTMLElement>(container, "#setting-2fa-allow-passwordless").getAttribute("aria-checked")).toBe(
      "true",
    );

    const secret = queryOrThrow<HTMLInputElement>(container, "#setting-captcha-secret");
    expect(secret.type).toBe("password");
    expect(secret.getAttribute("autocomplete")).toBe("new-password");
    expect(container.textContent).toContain("已配置密钥，留空保持不变");
    unmount();
  });

  it("切换 2FA 回写布尔补丁", () => {
    const { container, unmount } = renderSecurityForm();

    click(queryOrThrow(container, "#setting-security-2fa"));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({ securityTwoFactorRequired: false });
    unmount();
  });

  it("会话超时按数字回写，且只带自己的字段", async () => {
    const { container, unmount } = renderSecurityForm();

    await act(async () => {
      setValue(queryOrThrow<HTMLInputElement>(container, "#setting-session-timeout"), "60");
    });

    expect(onChange).toHaveBeenLastCalledWith({ securitySessionTimeoutMinutes: 60 });
    unmount();
  });

  it("登录尝试上限按数字回写", async () => {
    const { container, unmount } = renderSecurityForm();

    await act(async () => {
      setValue(queryOrThrow<HTMLInputElement>(container, "#setting-max-login-attempts"), "12");
    });

    expect(onChange).toHaveBeenLastCalledWith({ securityMaxLoginAttempts: 12 });
    unmount();
  });

  it("captcha 与注册开关分别回写自己的布尔字段", () => {
    const { container, unmount } = renderSecurityForm();

    click(queryOrThrow(container, "#setting-captcha-enabled"));
    click(queryOrThrow(container, "#setting-registration"));

    expect(onChange.mock.calls).toEqual([[{ securityCaptchaEnabled: false }], [{ allowRegistration: true }]]);
    unmount();
  });

  it("captcha Site Key 与 Secret 单字段回写", async () => {
    const { container, unmount } = renderSecurityForm();

    await act(async () => {
      setValue(queryOrThrow<HTMLInputElement>(container, "#setting-captcha-site-key"), "site-key-456");
    });
    await act(async () => {
      setValue(queryOrThrow<HTMLInputElement>(container, "#setting-captcha-secret"), "new-secret");
    });

    expect(onChange.mock.calls).toEqual([
      [{ securityCaptchaSiteKey: "site-key-456" }],
      [{ securityCaptchaSecret: "new-secret" }],
    ]);
    unmount();
  });

  it("密钥已配置为 false 时不显示提示", () => {
    const { container, unmount } = renderSecurityForm({
      values: { ...BASE_VALUES, securityCaptchaSecretConfigured: false },
    });

    expect(container.textContent).not.toContain("已配置密钥，留空保持不变");
    unmount();
  });

  it("勾选未生效端点时追加到末尾", () => {
    const { container, unmount } = renderSecurityForm();

    click(queryOrThrow(container, "#setting-captcha-endpoint--sign-in-email"));

    expect(onChange).toHaveBeenLastCalledWith({
      securityCaptchaEndpoints: ["/sign-up/email", "/sign-in/email"],
    });
    unmount();
  });

  it("取消已生效端点时只移除该端点并保持其余顺序", () => {
    const { container, unmount } = renderSecurityForm({
      values: {
        ...BASE_VALUES,
        securityCaptchaEndpoints: ["/sign-up/email", "/sign-in/email", "/change-password"],
      },
    });

    click(queryOrThrow(container, "#setting-captcha-endpoint--sign-in-email"));

    expect(onChange).toHaveBeenLastCalledWith({
      securityCaptchaEndpoints: ["/sign-up/email", "/change-password"],
    });
    unmount();
  });

  it("端点开关与标签按端点顺序渲染 12 项", () => {
    const { container, unmount } = renderSecurityForm();

    expect(container.querySelectorAll("[id^='setting-captcha-endpoint-']")).toHaveLength(12);
    expect(container.textContent).toContain("注册（邮箱）");
    expect(container.textContent).toContain("手机号登录");
    unmount();
  });

  it("注册标识只接受 email/username", () => {
    const { unmount } = renderSecurityForm();
    const onValueChange = selectByValue("email").onValueChange as (value: string) => void;

    onValueChange("phone");
    onValueChange("legacy-id");
    onValueChange("username");

    expect(onChange.mock.calls).toEqual([[{ registrationIdentifier: "username" }]]);
    unmount();
  });

  it("登录方式多选：开启 magic link / 关闭密码（保留其它方式）", () => {
    const { container, unmount } = renderSecurityForm();
    click(queryOrThrow(container, "#setting-login-method-magic_link"));
    expect(onChange).toHaveBeenLastCalledWith({
      loginMethods: ["password", "magic_link"],
    });
    unmount();

    onChange.mockClear();
    const second = renderSecurityForm({
      values: { ...BASE_VALUES, loginMethods: ["password", "magic_link"] },
    });
    click(queryOrThrow(second.container, "#setting-login-method-password"));
    expect(onChange).toHaveBeenLastCalledWith({ loginMethods: ["magic_link"] });
    second.unmount();
  });

  it("仅剩一种登录方式时开关禁用（至少启用一种）", () => {
    const { container, unmount } = renderSecurityForm();
    const only = queryOrThrow(container, "#setting-login-method-password") as HTMLButtonElement;
    expect(only.disabled).toBe(true);
    expect(queryOrThrow(container, "#setting-login-method-magic_link")).toBeTruthy();
    unmount();
  });

  it("captcha 服务商固定回写 cloudflare-turnstile", () => {
    const { unmount } = renderSecurityForm();
    const onValueChange = selectByValue("cloudflare-turnstile").onValueChange as (value: string) => void;

    onValueChange("hcaptcha");

    expect(onChange).toHaveBeenLastCalledWith({ securityCaptchaProvider: "cloudflare-turnstile" });
    unmount();
  });

  it("pending 时会话输入仍可编辑但保存禁用并显示保存中", () => {
    const { container, unmount } = renderSecurityForm({ dirty: true, pending: true });

    expect(queryOrThrow<HTMLInputElement>(container, "#setting-session-timeout").disabled).toBe(false);
    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-security']");
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe("保存中...");
    unmount();
  });

  it("disabled 时开关、输入与 Select 全部禁用，点击不提交", async () => {
    const { container, unmount } = renderSecurityForm({ dirty: true, disabled: true });

    expect(queryOrThrow<HTMLButtonElement>(container, "#setting-security-2fa").disabled).toBe(true);
    expect(queryOrThrow<HTMLButtonElement>(container, "#setting-captcha-enabled").disabled).toBe(true);
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-session-timeout").disabled).toBe(true);
    expect(queryOrThrow<HTMLInputElement>(container, "#setting-captcha-site-key").disabled).toBe(true);
    expect(selectByValue("email").disabled).toBe(true);
    expect(selectByValue("cloudflare-turnstile").disabled).toBe(true);

    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-security']");
    expect(save.disabled).toBe(true);
    await act(async () => {
      save.click();
    });
    expect(onSubmit).not.toHaveBeenCalled();
    unmount();
  });

  it("有改动时点击保存提交一次，无关组错误不展示", async () => {
    const { container, unmount } = renderSecurityForm({ dirty: true });

    const save = queryOrThrow<HTMLButtonElement>(container, "[data-testid='settings-save-security']");
    expect(save.disabled).toBe(false);
    await act(async () => {
      save.click();
    });

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-testid='settings-error-security']")).toBeNull();
    expect(container.querySelector("[data-testid='settings-error-site']")).toBeNull();
    unmount();
  });

  it("错误以安全组 testid 展示", () => {
    const { container, unmount } = renderSecurityForm({ error: "会话超时需在 5-1440 分钟之间" });

    const alert = queryOrThrow<HTMLElement>(container, "[data-testid='settings-error-security']");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe("会话超时需在 5-1440 分钟之间");
    unmount();
  });
});

describe("安全策略全字段交互覆盖", () => {
  it("每个数字输入与开关都能回写自己的补丁", async () => {
    const { container, unmount } = renderSecurityForm();
    const numberInputs = [...container.querySelectorAll<HTMLInputElement>("input[type='number']")];
    expect(numberInputs.length).toBeGreaterThanOrEqual(11);
    for (const input of numberInputs) {
      await act(async () => {
        setValue(input, String(Number(input.value || "0") + 1));
      });
    }
    const switches = [...container.querySelectorAll<HTMLElement>("[role='switch']:not([disabled])")];
    expect(switches.length).toBeGreaterThanOrEqual(8);
    for (const control of switches) {
      click(control);
    }
    expect(onChange.mock.calls.length).toBeGreaterThanOrEqual(numberInputs.length + switches.length);
    unmount();
  });
});
