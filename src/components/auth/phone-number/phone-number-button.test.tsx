import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("phone-number-button 组件可加载（导出存在）", async () => {
  const mod = await import("./phone-number-button");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
