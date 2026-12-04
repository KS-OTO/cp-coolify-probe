import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("international-phone-field 组件可加载（导出存在）", async () => {
  const mod = await import("./international-phone-field");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
