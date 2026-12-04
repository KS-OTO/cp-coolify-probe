/**
 * admin 常量测试（src/lib/auth/admin-constants.ts）。
 *
 * 锁定默认封禁原因/时长、代登录时长与三语封禁提示的 locale 选择口径。
 */
import { describe, expect, it } from "bun:test";

import {
  ADMIN_BANNED_USER_MESSAGES,
  ADMIN_DEFAULT_BAN_EXPIRES_IN,
  ADMIN_DEFAULT_BAN_REASON,
  ADMIN_IMPERSONATION_SESSION_DURATION,
  resolveBannedUserMessage,
} from "./admin-constants";

describe("admin 常量", () => {
  it("默认封禁 7 天、代登录 1 小时、默认原因非空", () => {
    expect(ADMIN_DEFAULT_BAN_EXPIRES_IN).toBe(604800);
    expect(ADMIN_IMPERSONATION_SESSION_DURATION).toBe(3600);
    expect(ADMIN_DEFAULT_BAN_REASON.length).toBeGreaterThan(0);
    // 契约 banExpiresIn 上限 365 天
    expect(ADMIN_DEFAULT_BAN_EXPIRES_IN).toBeLessThanOrEqual(31_536_000);
  });

  it("三语提示齐备且互不相同", () => {
    const messages = Object.values(ADMIN_BANNED_USER_MESSAGES);
    expect(messages).toHaveLength(3);
    for (const message of messages) expect(message.length).toBeGreaterThan(0);
    expect(new Set(messages).size).toBe(3);
  });

  it("按 locale 选择；未知/缺失回退英文", () => {
    expect(resolveBannedUserMessage({ locale: "zh-CN" })).toBe(ADMIN_BANNED_USER_MESSAGES["zh-CN"]);
    expect(resolveBannedUserMessage({ locale: "zh-HK" })).toBe(ADMIN_BANNED_USER_MESSAGES["zh-HK"]);
    expect(resolveBannedUserMessage({ locale: "en" })).toBe(ADMIN_BANNED_USER_MESSAGES.en);
    expect(resolveBannedUserMessage({ locale: "ja" })).toBe(ADMIN_BANNED_USER_MESSAGES.en);
    expect(resolveBannedUserMessage({})).toBe(ADMIN_BANNED_USER_MESSAGES.en);
    expect(resolveBannedUserMessage({ locale: 42 })).toBe(ADMIN_BANNED_USER_MESSAGES.en);
  });
});
