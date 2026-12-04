/**
 * App REST router 导出单测（issue #110）：路由聚合与错误状态映射再导出。
 *
 * `.route()` 是 @orpc/openapi/extensions/route 的 side-effect 扩展——
 * router 链路（procedures → contracts）在补丁注册后求值。
 */
import "@orpc/openapi/extensions/route";
import { describe, expect, it } from "bun:test";

import { ruleDataRouter } from "./router";

describe("ruleDataRouter 导出", () => {
  it("聚合五端点（来自 procedures）", () => {
    expect(Object.keys(ruleDataRouter).toSorted()).toEqual(["downloadUrl", "list", "overwrite", "remove", "upload"]);
  });
});
