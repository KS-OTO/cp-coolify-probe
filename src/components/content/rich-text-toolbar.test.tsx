/// <reference lib="dom" />

/**
 * 组件冒烟测试（复杂逻辑由 S1~S4 接缝覆盖）。
 */
import { describe, it, expect, mock } from "bun:test";

mock.module("server-only", () => ({}));

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () => ({}),
}));
mock.module("intlayer", () => ({
  getLocalizedUrl: (p: string, l: string) => `/${l}${p}`,
}));
mock.module("next/navigation", () => ({
  useRouter: () => ({ push: mock(() => {}) }),
}));

describe("rich-text-toolbar", () => {
  it("模块可加载", async () => {
    const mod = await import("./rich-text-toolbar");
    expect(mod).toBeDefined();
  });
});
