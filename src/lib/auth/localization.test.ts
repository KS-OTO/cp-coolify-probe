/**
 * localization 本地化映射测试。
 *
 * 用户故事：作为 zh-CN / zh-HK 用户，我在使用官方 better-auth-ui 组件（SignIn/SignUp/Settings/
 * UserProfile/ChangePassword 等）时，希望所有官方文案 key 都被翻译覆盖；当 locale 无法识别时，
 * 回退到官方默认英文，避免出现未翻译或空文案。
 *
 * 契约：
 * - 六个语言包（zh-CN/zh-HK × errors/auth/settings）的 key 集合与官方 `Localization` 类型完全一致。
 *   官方默认英文 `localization` 运行时对象即 `AuthLocalization` / `SettingsLocalization` 类型
 *   的实例，`Object.keys` 即为类型 key 全集（等价于对类型做 key 对比）。
 * - `getAuthLocalization` 对 zh-CN/zh-HK 返回对应完整语言包（errors + auth + settings 三段，值均非空）；
 *   对 en 及其他未知 locale 返回 undefined。
 * - `getAuthErrorMessage`（官方）合并 zh 语言包后，401/403/429/POPUP_BLOCKED/兜底路径均命中中文（A-60）。
 */
import { describe, expect, it } from "bun:test";

import { getAuthErrorMessage, localization } from "@better-auth-ui/core";

import {
  getAuthLocalization,
  zhCNAuthErrorsLocalization,
  zhCNAuthLocalization,
  zhCNSettingsLocalization,
  zhHKAuthErrorsLocalization,
  zhHKAuthLocalization,
  zhHKSettingsLocalization,
} from "./localization";

/** 官方默认英文语言包：`AuthLocalization` / `SettingsLocalization` 类型的运行时实例 */
const officialAuthKeys = Object.keys(localization.auth).toSorted();
const officialSettingsKeys = Object.keys(localization.settings).toSorted();
/** 官方 errors 段 12 个 key（A-60：中文环境 getAuthErrorMessage 兜底英文的缺口） */
const officialErrorsKeys = Object.keys(localization.errors).toSorted();

describe("localization（三语文案包）", () => {
  it("zh-CN auth 段 key 集合与官方 AuthLocalization 完全一致", () => {
    expect(Object.keys(zhCNAuthLocalization).toSorted()).toEqual(officialAuthKeys);
  });

  it("zh-HK auth 段 key 集合与官方 AuthLocalization 完全一致", () => {
    expect(Object.keys(zhHKAuthLocalization).toSorted()).toEqual(officialAuthKeys);
  });

  it("zh-CN settings 段 key 集合与官方 SettingsLocalization 完全一致", () => {
    expect(Object.keys(zhCNSettingsLocalization).toSorted()).toEqual(officialSettingsKeys);
  });

  it("zh-HK settings 段 key 集合与官方 SettingsLocalization 完全一致", () => {
    expect(Object.keys(zhHKSettingsLocalization).toSorted()).toEqual(officialSettingsKeys);
  });

  it("zh-CN / zh-HK errors 段 key 集合与官方 errors 段（12 key）完全一致", () => {
    expect(officialErrorsKeys.length).toBe(12);
    expect(Object.keys(zhCNAuthErrorsLocalization).toSorted()).toEqual(officialErrorsKeys);
    expect(Object.keys(zhHKAuthErrorsLocalization).toSorted()).toEqual(officialErrorsKeys);
  });

  it("errors 段中文文案非空且无英文单词残留", () => {
    for (const [locale, pack] of [
      ["zh-CN", zhCNAuthErrorsLocalization],
      ["zh-HK", zhHKAuthErrorsLocalization],
    ] as const) {
      for (const [key, value] of Object.entries(pack)) {
        expect(value.trim().length, `${locale} errors.${key} 为空`).toBeGreaterThan(0);
        expect(value, `${locale} errors.${key} 含英文残留`).not.toMatch(/[A-Za-z]{2,}/);
      }
    }
  });

  it("getAuthLocalization('zh-CN') 返回完整 auth + settings + errors 语言包且所有值非空", () => {
    const pack = getAuthLocalization("zh-CN");
    expect(pack).toEqual({
      errors: zhCNAuthErrorsLocalization,
      auth: zhCNAuthLocalization,
      settings: zhCNSettingsLocalization,
    });
    for (const value of Object.values(pack!.errors)) {
      expect(typeof value).toBe("string");
      expect(value.length).toBeGreaterThan(0);
    }
    for (const value of Object.values(pack!.auth)) {
      expect(typeof value).toBe("string");
      expect(value.length).toBeGreaterThan(0);
    }
    for (const value of Object.values(pack!.settings)) {
      expect(typeof value).toBe("string");
      expect(value.length).toBeGreaterThan(0);
    }
  });

  it("getAuthLocalization('zh-HK') 返回对应语言包", () => {
    expect(getAuthLocalization("zh-HK")).toEqual({
      errors: zhHKAuthErrorsLocalization,
      auth: zhHKAuthLocalization,
      settings: zhHKSettingsLocalization,
    });
  });

  it("getAuthErrorMessage 经 errors 段命中中文（官方解析函数直接断言）", () => {
    const zhCN = getAuthLocalization("zh-CN")!;
    const merged = { ...localization, ...zhCN };
    // 401/403/429 状态码兜底走 errors 段
    expect(getAuthErrorMessage({ status: 401, error: { message: "" } }, merged)).toBe(zhCN.errors.sessionExpired);
    expect(getAuthErrorMessage({ status: 403, error: { message: "" } }, merged)).toBe(zhCN.errors.permissionDenied);
    expect(getAuthErrorMessage({ status: 429, error: { message: "" } }, merged)).toBe(zhCN.errors.rateLimited);
    // 客户端错误码 POPUP_BLOCKED 走 errors.popupBlocked
    expect(getAuthErrorMessage({ error: { code: "POPUP_BLOCKED", message: "" } }, merged)).toBe(
      zhCN.errors.popupBlocked,
    );
    // 无任何信息 → generic 中文
    expect(getAuthErrorMessage({ status: 500 }, merged)).toBe(zhCN.errors.generic);
  });

  it("getAuthLocalization 对 en 及未知 locale 返回 undefined（回退官方默认英文）", () => {
    expect(getAuthLocalization("en")).toBeUndefined();
    expect(getAuthLocalization("fr-FR")).toBeUndefined();
    expect(getAuthLocalization("")).toBeUndefined();
  });
});
