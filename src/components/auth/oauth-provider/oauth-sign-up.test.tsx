import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("oauth-sign-up 组件可加载（导出存在）", async () => {
  const mod = await import("./oauth-sign-up");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
