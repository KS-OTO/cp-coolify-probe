/**
 * 设备动作错误构造器测试：错误码必须是冻结目录码，data 携带定位信息。
 */
import { describe, expect, it } from "bun:test";

import { DEVICE_ERROR_CODES } from "./contracts";
import { forbidden, invalidField, notFound, resumeCodeExpired } from "./device-action-errors";

describe("设备动作错误构造器", () => {
  it("invalidField → EC-55 且 data.field 为失败字段", () => {
    const error = invalidField("resumeCode");
    expect(error.code).toBe(DEVICE_ERROR_CODES.invalid);
    expect(error.data).toEqual({ field: "resumeCode" });
  });

  it("resumeCodeExpired → EC-903 且 data 标记一码一状态的过期原因", () => {
    const error = resumeCodeExpired();
    expect(error.code).toBe(DEVICE_ERROR_CODES.resumeCodeExpired);
    expect(error.data).toEqual({ field: "resumeCode", reason: "resume_code_expired" });
  });

  it("notFound / forbidden 使用冻结码且不带 data", () => {
    expect(notFound().code).toBe(DEVICE_ERROR_CODES.notFound);
    expect(forbidden().code).toBe(DEVICE_ERROR_CODES.forbidden);
    expect(notFound().data).toBeUndefined();
    expect(forbidden().data).toBeUndefined();
  });
});
