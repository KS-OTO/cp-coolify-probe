import { describe, expect, it, mock } from "bun:test";

/**
 * theme-plugin 工厂测试。
 *
 * - 静态主题分支：useTheme 合成闭包返回 theme/setTheme/themes
 * - hook 分支：透传消费者 useTheme
 * - 注册官方槽位：userMenuItems + accountCards
 *
 * 使用真实 @better-auth-ui/core 模块（dist 可直接加载）；mock 该 specifier
 * 会触发 bun 对 dist 的额外解析路径，导致导出解析失败。
 */
const { themePlugin } = await import("./theme-plugin");

describe("themePlugin", () => {
  it("静态分支：合成 useTheme 返回当前 theme/setTheme/themes", () => {
    const setTheme = mock(() => {});
    const plugin = themePlugin({ theme: "dark", setTheme, themes: ["light", "dark"] });
    const { useTheme } = plugin;
    const hook = useTheme();
    expect(hook.theme).toBe("dark");
    expect(hook.setTheme).toBe(setTheme);
    expect(hook.themes).toEqual(["light", "dark"]);
    hook.setTheme("light");
    expect(setTheme).toHaveBeenCalledWith("light");
  });

  it("hook 分支：透传消费者 useTheme", () => {
    const consumerHook = mock(() => ({ theme: "system", setTheme: mock(() => {}), themes: [] }));
    const plugin = themePlugin({ useTheme: consumerHook });
    expect(plugin.useTheme).toBe(consumerHook);
  });

  it("注册 userMenuItems 与 accountCards 槽位", () => {
    const plugin = themePlugin({ theme: "light", setTheme: mock(() => {}) });
    expect(plugin.userMenuItems).toHaveLength(1);
    expect(plugin.accountCards).toHaveLength(1);
    expect(plugin.id).toBeDefined();
  });

  it("hook 分支：插件自带 setTheme 为无操作基线（写入仅经消费者 hook）", () => {
    const consumerSetter = mock(() => {});
    const consumerHook = mock(() => ({ theme: "dark", setTheme: consumerSetter, themes: [] }));
    const plugin = themePlugin({ useTheme: consumerHook });

    expect(typeof plugin.setTheme).toBe("function");
    // 无操作基线：调用不抛错、不转发到消费者的 setTheme
    plugin.setTheme("light");
    plugin.setTheme("dark");
    expect(consumerSetter).not.toHaveBeenCalled();
  });
});
