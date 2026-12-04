/**
 * `resolveAccountId` 单测（A-22）：身份收敛后直接返回 `users.id`。
 */
import { describe, expect, it } from "bun:test";

import { resolveAccountId } from "./account-resolution";

describe("resolveAccountId", () => {
  it("返回账号主体的本地用户 ID", () => {
    expect(resolveAccountId({ userId: "u-01", deviceId: null })).toBe("u-01");
  });

  it("携带设备标识时仍返回 users.id", () => {
    expect(resolveAccountId({ userId: "u-01", deviceId: "dev_a" })).toBe("u-01");
  });

  it("是同步函数（不返回 Promise）", () => {
    const result = resolveAccountId({ userId: "u-01", deviceId: null });
    expect(result).not.toBeInstanceOf(Promise);
  });
});
