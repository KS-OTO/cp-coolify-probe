/**
 * 反馈域契约单测（P3-04 / APP API-48）。
 *
 * 锁路径/方法/成功码/安全方案与「一个 EC 一个 HTTP 状态」的对外映射：
 * 分钟频控 `RATE_LIMITED` 与日限额 `EC-62` 同为 429（`retry-after` 区分窗口）。
 */
import { getOpenAPIMeta } from "@orpc/openapi";

import { describe, expect, it } from "bun:test";

import { FEEDBACK_ERROR_CODES, FEEDBACK_ERROR_STATUS_MAP, feedbackContract, feedbackErrors } from "./contracts";

describe("feedbackContract", () => {
  it("只暴露一个端点", () => {
    expect(Object.keys(feedbackContract)).toEqual(["submitFeedback"]);
  });

  it("路径/方法/成功码/分组固定", () => {
    const meta = getOpenAPIMeta(feedbackContract.submitFeedback);
    expect(meta?.method).toBe("POST");
    expect(meta?.path).toBe("/api/v1/feedback");
    expect(meta?.successStatus).toBe(200);
    expect(meta?.tags).toEqual(["feedback"]);
  });

  it("声明双通道安全方案", () => {
    const spec = getOpenAPIMeta(feedbackContract.submitFeedback)?.spec?.({}) as
      | { security?: Array<Record<string, string[]>> }
      | undefined;
    expect(spec?.security).toEqual([{ deviceTokenAuth: [] }, { appJwtAuth: [] }]);
  });

  it("错误码集合固定", () => {
    expect(Object.keys(feedbackErrors).toSorted()).toEqual(Object.values(FEEDBACK_ERROR_CODES).toSorted());
  });

  it("错误码 → HTTP 状态整表固定（两种 429 不合并）", () => {
    expect(FEEDBACK_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-29": 403,
      "EC-54": 400,
      "EC-55": 422,
      RATE_LIMITED: 429,
      "EC-62": 429,
      "EC-901": 503,
    });
  });
});
