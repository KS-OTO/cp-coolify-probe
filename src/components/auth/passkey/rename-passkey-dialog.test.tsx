import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("rename-passkey-dialog 组件可加载（导出存在）", async () => {
  const mod = await import("./rename-passkey-dialog");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
