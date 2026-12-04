/**
 * admin-system 字典内容测试
 *
 * 校验 default export、key 注册表值；递归检查每个叶子均为三语 translation 节点且奇偶一致。
 */
import { describe, it, expect } from "bun:test";

import adminSystemContent from "./system.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };
type ContentNode = TranslationNode | Record<string, ContentNode>;

/** 递归校验 content 结构：普通对象只允许嵌套对象或三语 translation 叶子 */
function assertContentShape(node: ContentNode, path: string) {
  if (
    node !== null &&
    typeof node === "object" &&
    "nodeType" in node &&
    (node as TranslationNode).nodeType === "translation"
  ) {
    const trans = (node as TranslationNode).translation;
    expect(Object.keys(trans).toSorted(), `${path} 缺少三语`).toEqual(["en", "zh-CN", "zh-HK"]);
    for (const locale of ["zh-CN", "zh-HK", "en"] as const) {
      expect(typeof trans[locale], `${path}[${locale}] 应为非空字符串`).toBe("string");
      expect((trans[locale] as string).length, `${path}[${locale}] 为空`).toBeGreaterThan(0);
    }
    return;
  }
  expect(node, `${path} 应为 translation 节点或嵌套对象`).toBeTypeOf("object");
  for (const [key, child] of Object.entries(node as Record<string, ContentNode>)) {
    assertContentShape(child, `${path}.${key}`);
  }
}

describe("admin-system page.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminSystemContent).toBeDefined();
    expect(adminSystemContent.key).toBe("admin-system");
  });

  it("content 为三语 translation 节点且 key 集合奇偶一致", () => {
    assertContentShape(adminSystemContent.content as ContentNode, "content");
  });

  it("顶层 key 集合与注册表一致", () => {
    const keys = [
      "title",
      "description",
      "tabSite",
      "tabSecurity",
      "tabStorage",
      "tabAdvanced",
      "advancedTitle",
      "advancedDescription",
      "linkEmail",
      "linkSms",
      "linkStatus",
      "groupSite",
      "groupSiteDescription",
      "groupSecurity",
      "groupSecurityDescription",
      "groupEmail",
      "groupEmailDescription",
      "groupRegistration",
      "groupRegistrationDescription",
      "registrationAllow",
      "registrationAllowHint",
      "registrationIdentifier",
      "registrationIdentifierEmail",
      "registrationIdentifierUsername",
      "registrationIdentifierHint",
      "groupLoginMethods",
      "groupLoginMethodsDescription",
      "loginMethodPassword",
      "loginMethodMagicLink",
      "loginMethodEmailOtp",
      "loginMethodAtLeastOneHint",
      "siteName",
      "siteNamePlaceholder",
      "siteDescription",
      "siteDescriptionPlaceholder",
      "siteUrl",
      "siteUrlPlaceholder",
      "siteLogo",
      "siteLogoHint",
      "siteLogoUpload",
      "siteLogoReplace",
      "siteLogoRemove",
      "siteLogoUploadFailed",
      "siteLogoSaved",
      "siteLogoRemoved",
      "securityTwoFactorRequired",
      "securitySessionTimeout",
      "securitySessionUpdateAge",
      "securitySessionFresh",
      "securityMaxLoginAttempts",
      "securityLoginWindow",
      "groupPassword",
      "groupPasswordDescription",
      "passwordMinLength",
      "passwordMaxLength",
      "passwordBreachCheck",
      "passwordBreachEnvHint",
      "groupAccountLifecycle",
      "groupAccountLifecycleDescription",
      "requireEmailVerification",
      "allowChangeEmail",
      "allowDeleteAccount",
      "groupTwoFactorPolicy",
      "groupTwoFactorPolicyDescription",
      "twoFactorEmailOtp",
      "twoFactorTrustedDays",
      "twoFactorLockoutAttempts",
      "twoFactorLockoutMinutes",
      "twoFactorBackupCodes",
      "twoFactorAllowPasswordless",
      "emailFromName",
      "groupCaptcha",
      "groupCaptchaDescription",
      "captchaEnabled",
      "captchaProvider",
      "captchaProviderTurnstile",
      "captchaSiteKey",
      "captchaSiteKeyPlaceholder",
      "captchaSecret",
      "captchaSecretPlaceholder",
      "captchaSecretConfigured",
      "captchaEndpointHint",
      "captchaEndpointSignUp",
      "captchaEndpointSignIn",
      "captchaEndpointReset",
      "captchaEndpointChangePassword",
      "captchaEndpointSignInUsername",
      "captchaEndpointSignInSocial",
      "captchaEndpointSendOtp",
      "captchaEndpointSignInEmailOtp",
      "captchaEndpointEmailOtpReset",
      "captchaEndpointPhoneSendOtp",
      "captchaEndpointPhoneReset",
      "captchaEndpointPhoneSignIn",
      "emailFromNamePlaceholder",
      "emailFromAddress",
      "emailFromAddressPlaceholder",
      "emailFooterText",
      "emailFooterTextPlaceholder",
      "save",
      "saving",
      "msgSiteSaved",
      "msgSecuritySaved",
      "msgEmailSaved",
      "msgSaveFailed",
      "msgLoadFailed",
      "retry",
      "maintenanceTitle",
      "maintenanceDisabledNote",
    ];
    expect(Object.keys(adminSystemContent.content).toSorted()).toEqual([...keys].toSorted());
  });
});
