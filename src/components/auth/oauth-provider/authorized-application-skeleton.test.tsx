import { expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

it("authorized-application-skeleton 组件可加载（导出存在）", async () => {
  const mod = await import("./authorized-application-skeleton");
  expect(Object.values(mod).some((value) => typeof value === "function")).toBe(true);
});
