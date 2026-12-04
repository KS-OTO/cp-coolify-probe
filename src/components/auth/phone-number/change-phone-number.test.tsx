import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("change-phone-number 组件可加载（导出存在）", async () => {
  const mod = await import("./change-phone-number");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
