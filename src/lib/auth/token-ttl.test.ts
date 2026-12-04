import { describe, expect, it } from "bun:test";

import { AUTH_TOKEN_TTL_HOURS, AUTH_TOKEN_TTL_MINUTES } from "./token-ttl";

describe("AUTH_TOKEN_TTL（令牌有效期单一事实源）", () => {
  it("分钟级 TTL 与 A-27 收紧口径一致（验证 30 / 重置 15 / magic-link 5 / 邮件验证码 5 / 删号 60）", () => {
    expect(AUTH_TOKEN_TTL_MINUTES).toEqual({
      emailVerification: 30,
      passwordReset: 15,
      magicLink: 5,
      emailOtp: 5,
      deleteAccount: 60,
    });
  });

  it("小时级 TTL 与官方组织邀请默认一致（48h）", () => {
    expect(AUTH_TOKEN_TTL_HOURS.organizationInvitation).toBe(48);
  });

  it("全部为正整数（配置层 *60 转换不产生小数秒）", () => {
    for (const value of [...Object.values(AUTH_TOKEN_TTL_MINUTES), ...Object.values(AUTH_TOKEN_TTL_HOURS)]) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThan(0);
    }
  });
});
