import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("oauth-consent 组件可加载（导出存在）", async () => {
  const mod = await import("./oauth-consent");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
