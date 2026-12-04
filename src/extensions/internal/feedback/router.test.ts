/**
 * 反馈域路由出口单测（P3-04）：键集合 + 映射表与契约同源。
 */
import { describe, expect, it } from "bun:test";

import { FEEDBACK_ERROR_STATUS_MAP as sourceMap } from "./contracts";
import * as routerModule from "./router";

describe("feedback router", () => {
  it("导出处理器与映射表", () => {
    expect(Object.keys(routerModule).toSorted()).toEqual(["FEEDBACK_ERROR_STATUS_MAP", "feedbackRouter"]);
    expect(Object.keys(routerModule.feedbackRouter)).toEqual(["submitFeedback"]);
  });

  it("映射表与契约一致", () => {
    expect(routerModule.FEEDBACK_ERROR_STATUS_MAP).toEqual(sourceMap);
  });
});
