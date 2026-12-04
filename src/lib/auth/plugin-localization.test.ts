/**
 * 插件文案（src/lib/auth/plugin-localization.ts）测试：
 * - zh-CN / zh-HK 返回对应语言包，en 返回 undefined（官方英文默认）；
 * - 关键可见 key 已覆盖（组织/邮件登录/多账号/删除账户/主题/API Key/2FA）。
 */
import { describe, it, expect } from "bun:test";

import { emailOtpLocalization } from "@better-auth-ui/core/plugins/email-otp";
import { lastLoginMethodLocalization } from "@better-auth-ui/core/plugins/last-login-method";

import { getPluginLocalization } from "./plugin-localization";

describe("getPluginLocalization（插件三语文案）", () => {
  it("zh-CN 返回组织/邮件登录/多账号/删除账户/主题/API Key/2FA 文案", () => {
    const localization = getPluginLocalization("zh-CN");
    expect(localization?.organization?.organizations).toBe("组织");
    expect(localization?.organization?.members).toBe("成员");
    expect(localization?.magicLink?.magicLink).toBe("邮件登录");
    expect(localization?.multiSession?.switchAccount).toBe("切换账户");
    expect(localization?.deleteUser?.deleteAccount).toBe("删除账户");
    expect(localization?.theme?.dark).toBe("深色");
    expect(localization?.apiKey?.apiKeys).toBe("API Keys");
    expect(localization?.twoFactor?.twoFactor).toBe("两步验证");
    expect(localization?.lastLoginMethod?.lastUsed).toBe("最近使用");
    expect(localization?.lastLoginMethod?.lastUsedShort).toBe("最近");
  });

  it("zh-HK 返回繁体关键文案", () => {
    const localization = getPluginLocalization("zh-HK");
    expect(localization?.organization?.organizations).toBe("組織");
    expect(localization?.magicLink?.magicLink).toBe("電郵登入");
    expect(localization?.multiSession?.switchAccount).toBe("切換帳戶");
    expect(localization?.deleteUser?.deleteUserSuccess).toBe("帳戶已刪除");
    expect(localization?.theme?.dark).toBe("深色");
    expect(localization?.lastLoginMethod?.lastUsed).toBe("最近使用");
    expect(localization?.lastLoginMethod?.lastUsedShort).toBe("最近");
  });

  it("lastLoginMethod 段 key 与官方插件文案（A-60）完全一致", () => {
    const officialKeys = Object.keys(lastLoginMethodLocalization).toSorted();
    expect(Object.keys(getPluginLocalization("zh-CN")!.lastLoginMethod!).toSorted()).toEqual(officialKeys);
    expect(Object.keys(getPluginLocalization("zh-HK")!.lastLoginMethod!).toSorted()).toEqual(officialKeys);
  });

  it("emailOtp 段 key 与官方插件文案完全一致（中英混排防线）", () => {
    const officialKeys = Object.keys(emailOtpLocalization).toSorted();
    expect(Object.keys(getPluginLocalization("zh-CN")!.emailOtp!).toSorted()).toEqual(officialKeys);
    expect(Object.keys(getPluginLocalization("zh-HK")!.emailOtp!).toSorted()).toEqual(officialKeys);
    expect(getPluginLocalization("zh-CN")?.emailOtp?.sendCode).toBe("发送验证码");
    expect(getPluginLocalization("zh-HK")?.emailOtp?.sendCode).toBe("傳送驗證碼");
  });

  it("en 返回 undefined（官方默认英文，不重复维护）", () => {
    expect(getPluginLocalization("en")).toBeUndefined();
    expect(getPluginLocalization("ja")).toBeUndefined();
  });
});
