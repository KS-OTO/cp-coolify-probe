/**
 * 占位：App REST oRPC 路由（导出面替换落点，空路由表断言）。
 */
import { describe, expect, it } from "bun:test";

import { internalAppRouter } from "./app-rest-router";

describe("placeholders/app-rest-router", () => {
  it("空路由表（导出面无 /api/v1/** 端点）", () => {
    expect(Object.keys(internalAppRouter)).toEqual([]);
  });
});
