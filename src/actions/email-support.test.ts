import { describe, expect, it } from "bun:test";

import { STABLE_ERROR_CODES, invalid, toStableErrorCode } from "./email-support";

describe("email-support", () => {
  it("invalid 返回统一校验失败信封", () => {
    expect(invalid()).toEqual({
      ok: false,
      error: { code: "VALIDATION_ERROR", message: "参数无效" },
    });
  });

  it("白名单错误码原样透传", () => {
    for (const code of Object.keys(STABLE_ERROR_CODES)) {
      expect(toStableErrorCode(new Error(code))).toBe(code);
    }
  });

  it("未知错误塌缩为 EMAIL_OPERATION_FAILED", () => {
    expect(toStableErrorCode(new Error("connect ECONNREFUSED 10.0.0.1:5432"))).toBe("EMAIL_OPERATION_FAILED");
    expect(toStableErrorCode("not-an-error")).toBe("EMAIL_OPERATION_FAILED");
  });
});
