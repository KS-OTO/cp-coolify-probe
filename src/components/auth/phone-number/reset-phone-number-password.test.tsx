import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("reset-phone-number-password 组件可加载（导出存在）", async () => {
  const mod = await import("./reset-phone-number-password");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
