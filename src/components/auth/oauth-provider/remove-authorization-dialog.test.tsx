import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("remove-authorization-dialog 组件可加载（导出存在）", async () => {
  const mod = await import("./remove-authorization-dialog");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
