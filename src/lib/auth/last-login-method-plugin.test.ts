import { describe, expect, it } from "bun:test";

import { lastLoginMethodPlugin } from "./last-login-method-plugin";

describe("lastLoginMethodPlugin（工厂）", () => {
  it("id 为 core 的 lastLoginMethod", () => {
    expect(lastLoginMethodPlugin().id).toBe("lastLoginMethod");
  });

  it("携带 localization（持久化上次登录方式的分组文案）", () => {
    const plugin = lastLoginMethodPlugin();
    expect(typeof plugin.localization.lastUsed).toBe("string");
  });

  it("localization 选项透传", () => {
    const plugin = lastLoginMethodPlugin({ localization: { lastUsed: "Zuletzt verwendet" } });
    expect(plugin.localization.lastUsed).toBe("Zuletzt verwendet");
  });

  it("工厂可重复调用（每次返回新插件实例）", () => {
    const a = lastLoginMethodPlugin();
    const b = lastLoginMethodPlugin();
    expect(a).not.toBe(b);
    expect(a.id).toBe(b.id);
  });
});
