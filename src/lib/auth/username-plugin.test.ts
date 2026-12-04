/**
 * 用户故事：作为登录系统，我需要 username UI 插件把官方 username 模块适配成本
 * 项目口径——长度与服务端同源、用户名输入框有自定义渲染器、登录视图支持
 * 「用户名或邮箱」、中英文案齐备。
 *
 * 覆盖：插件 id、长度/查重选项、additionalFields 改写（render + required）、
 * 文案解析后仍保留 render/required、登录视图注册、三语文案回退。
 */
import { describe, expect, it } from "bun:test";

import { usernameLocalization } from "@better-auth-ui/core/plugins/username";

import { SignInUsername } from "@/components/auth/username/sign-in-username";
import { UsernameField } from "@/components/auth/username/username-field";

import { getUsernamePluginLocalization, usernamePlugin } from "./username-plugin";
import { USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH } from "./username-policy";

describe("usernamePlugin (src/lib/auth/username-plugin.ts)", () => {
  it("注册官方 id，长度与查重选项取本项目策略", () => {
    const plugin = usernamePlugin({ locale: "zh-CN" });
    expect(plugin.id).toBe("username");
    expect(plugin.minUsernameLength).toBe(USERNAME_MIN_LENGTH);
    expect(plugin.maxUsernameLength).toBe(USERNAME_MAX_LENGTH);
    expect(plugin.isUsernameAvailable).toBe(true);
    expect(plugin.usernamePrefix).toBe("");
  });

  it("username 附加字段挂 UsernameField 渲染器，默认非必填（注册方式由服务端设置决定）", () => {
    const fields = usernamePlugin({ locale: "zh-CN" }).additionalFields ?? [];
    const username = fields.find((field) => field.name === "username");

    expect(username?.render).toBe(UsernameField);
    expect(username?.required).toBe(false);
    expect(username?.signUp).toBe("above");
    // 未开启 displayUsername 时不额外增加展示名字段
    expect(fields.some((field) => field.name === "displayUsername")).toBe(false);
  });

  it("requireUsername=true 恢复官方必填语义", () => {
    const fields = usernamePlugin({ locale: "en", requireUsername: true }).additionalFields ?? [];
    expect(fields.find((field) => field.name === "username")?.required).toBe(true);
  });

  it("displayUsername=true 追加展示名字段且不改写其渲染器", () => {
    const fields = usernamePlugin({ locale: "en", displayUsername: true }).additionalFields ?? [];
    const display = fields.find((field) => field.name === "displayUsername");

    expect(display).toBeDefined();
    expect(display?.render).toBeUndefined();
  });

  it("登录视图替换为 SignInUsername（用户名用户必须能登录）", () => {
    expect(usernamePlugin({ locale: "zh-CN" }).views.auth.signIn).toBe(SignInUsername);
  });

  it("注册 usernamePrefix 时透传给字段渲染器读取", () => {
    expect(usernamePlugin({ locale: "en", usernamePrefix: "@" }).usernamePrefix).toBe("@");
    expect(usernamePlugin({ locale: "en" }).usernamePrefix).toBe("");
  });

  it("文案解析后仍保留 render/required，并采用解析出的 label", () => {
    const plugin = usernamePlugin({ locale: "zh-CN" });
    const resolved = plugin._localizationResolver?.(plugin, {
      direction: "ltr",
      languageTag: "zh-CN",
      localization: { ...plugin.localization, username: "登入名" },
    });

    const fields = resolved?.additionalFields ?? [];
    const username = fields.find((field) => field.name === "username");

    expect(username?.label).toBe("登入名");
    expect(username?.render).toBe(UsernameField);
    expect(username?.required).toBe(false);
  });

  it("中文文案覆盖官方 7 键，en 回退官方英文", () => {
    const zhCN = usernamePlugin({ locale: "zh-CN" });
    expect(zhCN.localization.username).toBe("用户名");
    expect(zhCN.localization.usernameOrEmailPlaceholder).toBe("用户名或邮箱");
    expect(zhCN.localization.usernameTaken).toBe("用户名已被占用，请换一个");

    const zhHK = usernamePlugin({ locale: "zh-HK" });
    expect(zhHK.localization.username).toBe("用戶名");
    expect(zhHK.localization.displayUsername).toBe("顯示用戶名");

    const en = usernamePlugin({ locale: "en" });
    expect(en.localization.username).toBe(usernameLocalization.username);
    expect(getUsernamePluginLocalization("en")).toBeUndefined();
    expect(getUsernamePluginLocalization("ja")).toBeUndefined();
  });
});
