/**
 * 占位：内部层 Admin oRPC 路由（导出面替换落点，空路由表断言）。
 */
import { describe, expect, it } from "bun:test";

import { internalAdminRouter } from "./admin-router";

describe("placeholders/admin-router", () => {
  it("空路由表（导出面无内部 procedure）", () => {
    expect(Object.keys(internalAdminRouter)).toEqual([]);
  });
});
