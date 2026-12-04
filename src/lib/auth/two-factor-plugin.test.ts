/**
 * two-factor-plugin 契约测试。
 *
 * 用户故事：作为接入方，我使用 `twoFactorPlugin` 工厂注册双因素认证界面时，希望插件对象携带
 * 官方核心插件（@better-auth-ui/core/plugins）的默认行为，并叠加本项目的视图贡献：
 * `securityCards: [TwoFactorSettings]` 与 `views.auth.twoFactor: TwoFactorChallenge`，
 * 同时传入的选项能透传给核心插件。
 *
 * 契约：
 * - `twoFactorPlugin.id` 与官方 core 插件 id 一致（"twoFactor"），且自身为可调用工厂（带静态 id）
 * - 调用工厂返回 `{ ...coreTwoFactorPlugin(options), id, securityCards, views }` 结构
 * - 核心默认值：codeLength=6 / backupCodes=true / trustDevice=true / allowPasswordless=false /
 *   viewPaths.auth.twoFactor="two-factor"
 * - 选项透传：codeLength / path / backupCodes / trustDevice / allowPasswordless
 * - securityCards 为单元素数组、views.auth.twoFactor 为 challenge 组件（此处以 stub 断言结构）
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("@/components/auth/two-factor/two-factor-challenge", () => ({
  TwoFactorChallenge: "TwoFactorChallengeStub",
}));
mock.module("@/components/auth/two-factor/two-factor-settings", () => ({
  TwoFactorSettings: "TwoFactorSettingsStub",
}));

const { twoFactorPlugin } = await import("./two-factor-plugin");

describe("twoFactorPlugin（createAuthPlugin 工厂）", () => {
  it("id 与官方 core 插件一致（twoFactor）", () => {
    expect(twoFactorPlugin.id).toBe("twoFactor");
  });

  it("twoFactorPlugin 是可调用工厂（附带静态 id）", () => {
    expect(typeof twoFactorPlugin).toBe("function");
  });

  it("默认调用返回核心插件默认行为 + 本项目视图贡献", () => {
    const plugin = twoFactorPlugin();
    // 官方核心插件默认值
    expect(plugin.id).toBe("twoFactor");
    expect(plugin.codeLength).toBe(6);
    expect(plugin.backupCodes).toBe(true);
    expect(plugin.trustDevice).toBe(true);
    expect(plugin.allowPasswordless).toBe(false);
    expect(plugin.viewPaths).toEqual({ auth: { twoFactor: "two-factor" } });
    // 本项目视图贡献
    expect(plugin.securityCards).toEqual(["TwoFactorSettingsStub"]);
    expect(plugin.views).toEqual({ auth: { twoFactor: "TwoFactorChallengeStub" } });
  });

  it("选项透传给核心插件（codeLength/path/backupCodes/trustDevice/allowPasswordless）", () => {
    const plugin = twoFactorPlugin({
      codeLength: 8,
      path: "tfa",
      backupCodes: false,
      trustDevice: false,
      allowPasswordless: true,
    });
    expect(plugin.codeLength).toBe(8);
    expect(plugin.backupCodes).toBe(false);
    expect(plugin.trustDevice).toBe(false);
    expect(plugin.allowPasswordless).toBe(true);
    expect(plugin.viewPaths.auth.twoFactor).toBe("tfa");
  });

  it("securityCards 与 views 保持稳定结构（单元素数组 / 嵌套对象）", () => {
    const plugin = twoFactorPlugin();
    expect(Array.isArray(plugin.securityCards)).toBe(true);
    expect(plugin.securityCards).toHaveLength(1);
    expect(plugin.views.auth.twoFactor).toBe("TwoFactorChallengeStub");
  });
});
