/**
 * 语言协商测试（C-06）。
 */
import { describe, expect, it } from "bun:test";

import { DEFAULT_LOCALE, contentLanguage, negotiateLocale, parseAcceptLanguage, resolveLocale } from "./locale";

describe("语言标签归一", () => {
  it("支持集三值原样保留", () => {
    expect(resolveLocale("zh-CN")).toEqual({ locale: "zh-CN", matched: true });
    expect(resolveLocale("zh-Hant")).toEqual({ locale: "zh-Hant", matched: true });
    expect(resolveLocale("en")).toEqual({ locale: "en", matched: true });
  });

  it("地区别名归一到等价受支持语言（#55 定稿）", () => {
    for (const tag of ["zh-TW", "zh-HK", "zh-MO"]) {
      expect(resolveLocale(tag)).toEqual({ locale: "zh-Hant", matched: true });
    }
    for (const tag of ["zh", "zh-Hans", "zh-SG"]) {
      expect(resolveLocale(tag)).toEqual({ locale: "zh-CN", matched: true });
    }
    expect(resolveLocale("en-GB")).toEqual({ locale: "en", matched: true });
  });

  it("带扩展子标签的标签按主语言-地区两段归一", () => {
    expect(resolveLocale("en-US-u-nu-latn")).toEqual({ locale: "en", matched: true });
  });

  it("无法识别时回落 zh-CN 且标记未命中（写接口据此 422）", () => {
    expect(resolveLocale("fr-FR")).toEqual({ locale: DEFAULT_LOCALE, matched: false });
    expect(resolveLocale("")).toEqual({ locale: DEFAULT_LOCALE, matched: false });
    expect(resolveLocale(null)).toEqual({ locale: DEFAULT_LOCALE, matched: false });
  });
});

describe("Accept-Language 解析", () => {
  it("按权重降序，q=0 丢弃", () => {
    const parsed = parseAcceptLanguage("fr-FR;q=0.8, en;q=0.9, zh-CN;q=0, zh-Hant");
    expect(parsed.map((item) => item.tag)).toEqual(["zh-Hant", "en", "fr-FR"]);
  });

  it("缺省权重为 1，非法权重按 0 处理", () => {
    const parsed = parseAcceptLanguage("en, zh-CN;q=abc");
    expect(parsed).toEqual([{ tag: "en", quality: 1 }]);
  });

  it("空头返回空列表", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage("  ")).toEqual([]);
  });
});

describe("协商结果", () => {
  it("取第一个可命中的偏好", () => {
    expect(negotiateLocale("fr-FR, zh-TW;q=0.7, en;q=0.5")).toEqual({
      locale: "zh-Hant",
      matched: true,
    });
  });

  it("全部不可命中时回落且标记未命中", () => {
    expect(negotiateLocale("fr-FR, de-DE")).toEqual({ locale: "zh-CN", matched: false });
  });

  it("Content-Language 与协商结果同值", () => {
    expect(contentLanguage("zh-Hant")).toBe("zh-Hant");
  });
});
