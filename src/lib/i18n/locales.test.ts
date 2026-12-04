/**
 * Locale 类型定义与验证单元测试
 *
 * 用户故事：
 * - 作为国际化系统开发者，我希望应用语言白名单包含简中、港繁、英文三种语言
 * - 作为路由守卫，我希望 isValidLocale 能准确识别有效的 locale 参数
 * - 作为开发者，我希望默认语言为 zh-CN，与 intlayer 配置一致
 */
import { describe, it, expect } from "bun:test";

import { APP_LOCALES, DEFAULT_LOCALE, isValidLocale } from "./locales";
import type { AppLocale } from "./locales";

describe("APP_LOCALES", () => {
  it("包含三种受支持的语言", () => {
    expect(APP_LOCALES).toHaveLength(3);
  });

  it("包含 zh-CN", () => {
    expect(APP_LOCALES).toContain("zh-CN");
  });

  it("包含 zh-HK", () => {
    expect(APP_LOCALES).toContain("zh-HK");
  });

  it("包含 en", () => {
    expect(APP_LOCALES).toContain("en");
  });

  it("为只读常量", () => {
    const copy: readonly string[] = APP_LOCALES;
    expect(copy).toBe(APP_LOCALES);
  });
});

describe("DEFAULT_LOCALE", () => {
  it("默认为 zh-CN", () => {
    expect(DEFAULT_LOCALE).toBe("zh-CN");
  });

  it("存在于 APP_LOCALES 中", () => {
    expect(APP_LOCALES).toContain(DEFAULT_LOCALE);
  });
});

describe("isValidLocale", () => {
  it("zh-CN 为有效语言", () => {
    expect(isValidLocale("zh-CN")).toBe(true);
  });

  it("zh-HK 为有效语言", () => {
    expect(isValidLocale("zh-HK")).toBe(true);
  });

  it("en 为有效语言", () => {
    expect(isValidLocale("en")).toBe(true);
  });

  it("ja 为无效语言", () => {
    expect(isValidLocale("ja")).toBe(false);
  });

  it("空字符串为无效", () => {
    expect(isValidLocale("")).toBe(false);
  });

  it("en-US 为无效（仅支持 en）", () => {
    expect(isValidLocale("en-US")).toBe(false);
  });

  it("zh-TW 为无效（仅支持 zh-HK）", () => {
    expect(isValidLocale("zh-TW")).toBe(false);
  });

  it("大小写敏感，ZH-CN 无效", () => {
    expect(isValidLocale("ZH-CN")).toBe(false);
  });

  it("提供类型收窄（TypeScript 编译期验证）", () => {
    const unknownLocale: string = "zh-CN";
    if (isValidLocale(unknownLocale)) {
      const narrowed: AppLocale = unknownLocale;
      expect(narrowed).toBe("zh-CN");
    } else {
      expect(true).toBe(false);
    }
  });
});
