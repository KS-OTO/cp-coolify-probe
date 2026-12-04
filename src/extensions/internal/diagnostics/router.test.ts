/**
 * 诊断域路由出口单测（P3-03）：键集合 + 映射表与契约同源。
 */
import { describe, expect, it } from "bun:test";

import { DIAGNOSTICS_ERROR_STATUS_MAP as sourceMap } from "./contracts";
import * as routerModule from "./router";

describe("diagnostics router", () => {
  it("导出处理器与映射表", () => {
    expect(Object.keys(routerModule).toSorted()).toEqual(["DIAGNOSTICS_ERROR_STATUS_MAP", "diagnosticsRouter"]);
    expect(Object.keys(routerModule.diagnosticsRouter)).toEqual(["uploadBundle"]);
  });

  it("映射表与契约一致", () => {
    expect(routerModule.DIAGNOSTICS_ERROR_STATUS_MAP).toEqual(sourceMap);
  });
});
