import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("forgot-phone-number-password 组件可加载（导出存在）", async () => {
  const mod = await import("./forgot-phone-number-password");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
