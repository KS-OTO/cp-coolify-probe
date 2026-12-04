import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("remove-phone-number-dialog 组件可加载（导出存在）", async () => {
  const mod = await import("./remove-phone-number-dialog");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
