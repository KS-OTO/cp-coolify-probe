/**
 * UI 能力面映射测试（A-01 / A-33 / A-41）。
 *
 * 用户故事：作为 auth UI 装配方，我要把**服务端**能力标志（`AuthCapabilities`）
 * 镜像成客户端配置，而不是用环境变量二次猜测；能力缺省必须「保守 = 未就绪」，
 * 且注册成功后的落点必须与服务端 `requireEmailVerification` 真值一致——
 * 否则会出现「服务端不发会话、客户端跳 dashboard」的 A-01 死路。
 *
 * 契约：
 * - `resolveUiAuthCapabilities(undefined)` → 全未就绪面（不发验证邮件、无 magic-link、
 *   无邮件确认删除、不可改邮箱、2FA 仅 totp、无 rememberMe）
 * - `emailVerificationRequired` 优先取服务端同名字段；缺失时回退 `emailDeliveryReady`
 *   （W1 落地前保持现网等价行为）
 * - `magicLinkEnabled` / `deleteVerificationEnabled` / `changeEmailEnabled` 原样镜像
 * - `twoFactorMethods` 原样保留服务端声明的方法（挑战页用）；注册入口在 provider 收敛为 TOTP
 * - `signUpLandingView`：要求邮箱验证 → `verify-email`；否则 → `account-ready`
 */
import { describe, expect, it } from "bun:test";

import { resolveUiAuthCapabilities, signUpVerificationSegment } from "./auth-capabilities";

describe("resolveUiAuthCapabilities（服务端能力 → UI 能力面）", () => {
  it("未注入能力（undefined）→ 保守的未就绪面", () => {
    expect(resolveUiAuthCapabilities(undefined)).toEqual({
      emailDeliveryReady: false,
      emailVerificationRequired: false,
      loginMethods: ["password"],
      passwordLoginEnabled: true,
      magicLinkEnabled: false,
      emailOtpEnabled: false,
      deleteVerificationEnabled: false,
      changeEmailEnabled: false,
      twoFactorMethods: ["totp"],
      twoFactorTrustDeviceDays: 30,
      passwordMinLength: 8,
      passwordMaxLength: 128,
      rememberMe: false,
      captchaReady: false,
      captchaSiteKey: "",
      registrationIdentifier: "email",
      allowRegistration: true,
      twoFactorRequired: false,
    });
  });

  it("镜像服务端真值：emailDeliveryReady=true 时四项邮件能力全开", () => {
    const ui = resolveUiAuthCapabilities({
      emailDeliveryReady: true,
      magicLinkEnabled: true,
      emailOtpEnabled: true,
      deleteVerificationEnabled: true,
      changeEmailEnabled: true,
      twoFactorMethods: ["totp"],
    });
    expect(ui).toEqual({
      emailDeliveryReady: true,
      emailVerificationRequired: true,
      loginMethods: ["password"],
      passwordLoginEnabled: true,
      magicLinkEnabled: true,
      emailOtpEnabled: true,
      deleteVerificationEnabled: true,
      changeEmailEnabled: true,
      twoFactorMethods: ["totp"],
      twoFactorTrustDeviceDays: 30,
      passwordMinLength: 8,
      passwordMaxLength: 128,
      rememberMe: false,
      captchaReady: false,
      captchaSiteKey: "",
      registrationIdentifier: "email",
      allowRegistration: true,
      twoFactorRequired: false,
    });
  });

  it("登录方式与注册开关镜像：关闭密码登录/注册时 UI 不再渲染入口", () => {
    const ui = resolveUiAuthCapabilities({
      emailDeliveryReady: true,
      loginMethods: ["magic_link"],
      passwordLoginEnabled: false,
      magicLinkEnabled: true,
      emailOtpEnabled: false,
      allowRegistration: false,
    } as Parameters<typeof resolveUiAuthCapabilities>[0]);
    expect(ui.loginMethods).toEqual(["magic_link"]);
    expect(ui.passwordLoginEnabled).toBe(false);
    expect(ui.allowRegistration).toBe(false);
  });

  it("emailVerificationRequired 显式下发时优先于 emailDeliveryReady（不自行推导）", () => {
    const ui = resolveUiAuthCapabilities({
      emailDeliveryReady: false,
      emailVerificationRequired: true,
      magicLinkEnabled: false,
      deleteVerificationEnabled: false,
      changeEmailEnabled: false,
      twoFactorMethods: ["totp"],
    } as Parameters<typeof resolveUiAuthCapabilities>[0]);
    expect(ui.emailVerificationRequired).toBe(true);
    expect(ui.emailDeliveryReady).toBe(false);
  });

  it("rememberMe / captchaReady 扩展位透传（本轮恒 false，不渲染相关心智）", () => {
    const ui = resolveUiAuthCapabilities({
      emailDeliveryReady: true,
      magicLinkEnabled: true,
      deleteVerificationEnabled: true,
      changeEmailEnabled: true,
      twoFactorMethods: ["totp"],
      rememberMe: true,
      captchaReady: true,
    });
    expect(ui.rememberMe).toBe(true);
  });

  it("twoFactorMethods 缺省回退 [totp]；服务端声明 otp 时挑战页保留", () => {
    const missing = resolveUiAuthCapabilities({
      emailDeliveryReady: true,
      magicLinkEnabled: true,
      deleteVerificationEnabled: true,
      changeEmailEnabled: true,
    } as Parameters<typeof resolveUiAuthCapabilities>[0]);
    expect(missing.twoFactorMethods).toEqual(["totp"]);

    const withOtp = resolveUiAuthCapabilities({
      emailDeliveryReady: true,
      magicLinkEnabled: true,
      deleteVerificationEnabled: true,
      changeEmailEnabled: true,
      twoFactorMethods: ["totp", "otp"] as unknown as Array<"totp">,
    });
    expect(withOtp.twoFactorMethods).toEqual(["totp", "otp"]);
  });
});

describe("signUpVerificationSegment（A-01 注册落点矩阵）", () => {
  const base = {
    emailDeliveryReady: true,
    magicLinkEnabled: true,
    deleteVerificationEnabled: true,
    changeEmailEnabled: true,
    twoFactorMethods: ["totp"] as Array<"totp">,
  };

  it("邮件已投递 → 业务结果页 register-result（显示目标邮箱 + 重发）", () => {
    expect(signUpVerificationSegment(resolveUiAuthCapabilities(base), "verify-email")).toBe("register-result");
  });

  it("邮件未投递 → 官方 verify-email 视图（卡片自带「通道不可用」诚实说明）", () => {
    expect(
      signUpVerificationSegment(resolveUiAuthCapabilities({ ...base, emailDeliveryReady: false }), "verify-email"),
    ).toBe("verify-email");
  });

  it("能力未注入（undefined）→ 官方 verify-email 视图（保守，不宣称已发信）", () => {
    expect(signUpVerificationSegment(undefined, "verify-email")).toBe("verify-email");
  });

  it("尊重接入方自定义的 verifyEmail 段", () => {
    expect(
      signUpVerificationSegment(resolveUiAuthCapabilities({ ...base, emailDeliveryReady: false }), "custom-verify"),
    ).toBe("custom-verify");
  });

  it("服务端要求验证（emailVerificationRequired）时落点绝不指向 dashboard", () => {
    const landing = signUpVerificationSegment(resolveUiAuthCapabilities(base), "verify-email");
    expect(landing).not.toBe("dashboard");
    expect(landing.startsWith("/")).toBe(false);
  });
});
