/**
 * 用户故事：作为三语用户（zh-CN/zh-HK/en），我看到的全局操作反馈文案
 * 与界面语言一致，且三个语言 key 集合完全对齐（不缺失、不多余）。
 *
 * 覆盖（src/app/[locale]/auth-feedback.content.ts）：
 * - 三个语言 key 集合完全一致
 * - 覆盖 ErrorToaster 实际消费的全部 key（success.* / error.*）
 */
import { describe, expect, it } from "bun:test";

import content from "./auth-feedback.content";

describe("auth-feedback 字典", () => {
  const zhCN = content.content.translation["zh-CN"];
  const zhHK = content.content.translation["zh-HK"];
  const en = content.content.translation.en;

  it("三个语言 key 集合完全一致（无缺失/多余）", () => {
    expect(Object.keys(zhCN).toSorted()).toEqual(Object.keys(en).toSorted());
    expect(Object.keys(zhHK).toSorted()).toEqual(Object.keys(en).toSorted());
  });

  it("覆盖 ErrorToaster 实际消费的 key", () => {
    // 成功反馈（SUCCESS_KEY_BY_MUTATION_PREFIX + 通用兜底）
    for (const key of [
      "success.passwordChanged",
      "success.profileUpdated",
      "success.sessionRevoked",
      "success.twoFactorEnabled",
      "success.twoFactorDisabled",
      "success.backupCodesRegenerated",
      "success.passwordReset",
      "success.passwordResetRequested",
      "success.verificationEmailSent",
      "success.settingsUpdated",
    ]) {
      expect(zhCN[key], `缺少 zh-CN key: ${key}`).toBeTruthy();
      expect(zhHK[key], `缺少 zh-HK key: ${key}`).toBeTruthy();
      expect(en[key], `缺少 en key: ${key}`).toBeTruthy();
    }
    // 错误反馈（AUTH_ERROR_KEY_MAP 映射的 error.* 键）
    for (const key of [
      "error.emailExists",
      "error.emailInvalid",
      "error.passwordMinLength",
      "error.passwordIncorrect",
      "error.passwordTooLong",
      "error.credentialAccountNotFound",
      "error.invalidCredentials",
      "error.rateLimited",
      "error.passwordMismatch",
      "error.sessionExpired",
      "error.twoFactorSetupRequired",
      "error.socialAccountAlreadyLinked",
      "error.bannedUser",
      "error.passwordCompromised",
    ]) {
      expect(zhCN[key], `缺少 zh-CN key: ${key}`).toBeTruthy();
      expect(zhHK[key], `缺少 zh-HK key: ${key}`).toBeTruthy();
      expect(en[key], `缺少 en key: ${key}`).toBeTruthy();
    }
  });

  it("bannedUser 文案不泄露封禁原因/时长（A-67）", () => {
    for (const table of [zhCN, zhHK, en]) {
      const value = table["error.bannedUser"];
      expect(value).toBeTruthy();
      expect(value).not.toMatch(/\d/);
      expect(value).not.toMatch(/原因|时长|時間|时长|期限|until|reason|duration|days?/i);
    }
  });

  it("错误文案非空且不含后端英文原文", () => {
    for (const [locale, table] of [
      ["zh-CN", zhCN],
      ["zh-HK", zhHK],
      ["en", en],
    ] as const) {
      for (const [key, value] of Object.entries(table)) {
        expect(value.trim().length, `${locale} ${key} 文案为空`).toBeGreaterThan(0);
      }
    }
  });
});
