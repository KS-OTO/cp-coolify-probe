import { describe, expect, it } from "bun:test";

import { ManageAccounts } from "@/components/auth/multi-session/manage-accounts";
import { SwitchAccountSubmenu } from "@/components/auth/multi-session/switch-account-submenu";

import { multiSessionPlugin } from "./multi-session-plugin";

describe("multiSessionPlugin（工厂）", () => {
  it("id 为 core 的 multiSession", () => {
    expect(multiSessionPlugin().id).toBe("multiSession");
  });

  it("注册 accountCards = [ManageAccounts]", () => {
    const plugin = multiSessionPlugin();
    expect(plugin.accountCards).toEqual([ManageAccounts]);
  });

  it("注册 userMenuItems = [SwitchAccountSubmenu]", () => {
    const plugin = multiSessionPlugin();
    expect(plugin.userMenuItems).toEqual([SwitchAccountSubmenu]);
  });

  it("选项透传（localization 覆盖）", () => {
    const plugin = multiSessionPlugin({ localization: { manageAccounts: "Devices" } });
    expect(plugin.localization.manageAccounts).toBe("Devices");
  });

  it("重复调用返回互相独立但等价的插件", () => {
    const a = multiSessionPlugin();
    const b = multiSessionPlugin();
    expect(a).not.toBe(b);
    expect(a.id).toBe(b.id);
    expect(a.accountCards).toEqual(b.accountCards);
  });
});
