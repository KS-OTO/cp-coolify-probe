import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

/**
 * content-types 为纯类型模块（运行时无导出，行为由 content.test.ts 聚合覆盖）。
 */
describe("content-types", () => {
  it("模块可加载（纯类型模块）", async () => {
    const mod = await import("./content-types");
    expect(mod).toBeDefined();
  });
});
