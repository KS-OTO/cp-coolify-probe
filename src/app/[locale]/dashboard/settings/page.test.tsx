/**
 * 用户故事：
 * U08 安全中心聚合壳默认路由（/dashboard/settings）：
 * 作为用户访问设置中心根路径时，应按当前语言重定向到「账户」Tab
 * （`/<locale>/dashboard/settings/account`）。
 *
 * 实现说明：
 * - settings/page.tsx 已重构为 Server Component 重定向壳（不再渲染表单），
 *   测试改为直接调用页面函数并断言 next/navigation redirect 的目标路径。
 * - next-intlayer/server 的 getLocale 在客户端环境模块加载即抛错
 *   （createServerContext only works in Server Components），故先 mock 再加载。
 */
import { describe, it, expect, mock } from "bun:test";

const mockRedirect = mock(() => {
  // 模拟 next/navigation 真实行为：redirect 抛出哨兵异常中断渲染
  throw new Error("NEXT_REDIRECT");
});

mock.module("next/navigation", () => ({
  redirect: mockRedirect,
}));

mock.module("next-intlayer/server", () => ({
  getLocale: mock(async () => "zh-CN"),
}));

const { default: SettingsIndexPage } = await import("./page");

describe("SettingsIndexPage（U08 聚合壳重定向）", () => {
  it("应导出默认 async 函数组件", () => {
    expect(SettingsIndexPage).toBeDefined();
    expect(typeof SettingsIndexPage).toBe("function");
  });

  it("zh-CN 下重定向到 /zh-CN/dashboard/settings/account", async () => {
    mockRedirect.mockClear();
    await expect(SettingsIndexPage()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/zh-CN/dashboard/settings/account");
  });
});
