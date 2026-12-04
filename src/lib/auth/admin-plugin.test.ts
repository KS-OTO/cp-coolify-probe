/**
 * admin UI 插件包装测试（src/lib/auth/admin-plugin.ts）。
 *
 * 覆盖：官方插件 id、角色候选与默认角色同源（normal-user 首位）、三语文案
 * 合并（zh-CN / zh-HK 覆盖、en 回退官方英文）、代登录落点与 IP 展示开关。
 */
import { describe, expect, it } from "bun:test";

import { adminLocalization } from "@better-auth-ui/core/plugins/admin";

import {
  ADMIN_UI_IMPERSONATION_REDIRECT,
  ADMIN_UI_PLUGIN_ROLES,
  adminUiPlugin,
  getAdminPluginLocalization,
} from "./admin-plugin";

describe("adminUiPlugin", () => {
  it("注册官方 admin 插件 id 与角色候选（normal-user 为首位 ⇒ 默认角色）", () => {
    const plugin = adminUiPlugin({ locale: "zh-CN" });
    expect(plugin.id).toBe("admin");
    expect(plugin.roles).toEqual([...ADMIN_UI_PLUGIN_ROLES]);
    expect(plugin.roles[0]).toBe("normal-user");
    expect(plugin.defaultRole).toBe("normal-user");
    expect(plugin.adminRoles).toEqual(["admin"]);
    // 单角色模型：官方默认多角色会写入 "admin,normal-user"，自研守卫的
    // `role === "admin"` 严格比较会把账号锁在后台外
    expect(plugin.allowMultipleRoles).toBe(false);
  });

  it("中文文案深合并官方默认（未覆盖 key 保留官方英文）", () => {
    const zhCN = adminUiPlugin({ locale: "zh-CN" });
    expect(zhCN.localization.users).toBe("用户");
    expect(zhCN.localization.stopImpersonating).toBe("结束代登录");
    expect(zhCN.localization.sortNewest).toBe(adminLocalization.sortNewest);

    const zhHK = adminUiPlugin({ locale: "zh-HK" });
    expect(zhHK.localization.users).toBe("用戶");
    expect(zhHK.localization.sessions).toBe("工作階段");
  });

  it("英文（或其他 locale）回退官方默认文案", () => {
    const en = adminUiPlugin({ locale: "en" });
    expect(en.localization.users).toBe(adminLocalization.users);
    expect(en.localization.stopImpersonating).toBe("Stop impersonating");
    expect(getAdminPluginLocalization("en")).toBeUndefined();
    expect(getAdminPluginLocalization("ja")).toBeUndefined();
  });

  it("代登录默认落点为控制台，IP 默认展示，可显式覆盖", () => {
    expect(adminUiPlugin({ locale: "zh-CN" }).impersonationRedirectTo).toBe(ADMIN_UI_IMPERSONATION_REDIRECT);
    expect(adminUiPlugin({ locale: "zh-CN" }).showIpAddress).toBe(true);
    const custom = adminUiPlugin({
      locale: "zh-CN",
      impersonationRedirectTo: "/admin/users",
      showIpAddress: false,
      roles: ["normal-user", "admin"],
    });
    expect(custom.impersonationRedirectTo).toBe("/admin/users");
    expect(custom.showIpAddress).toBe(false);
    expect(custom.roles).toEqual(["normal-user", "admin"]);
  });
});
