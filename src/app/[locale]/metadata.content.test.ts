/**
 * metadata 字典结构测试。
 *
 * 断言契约：
 * - 默认导出存在且 key 等于注册表值 `metadata`
 * - content 包含 title / description 两个翻译节点
 * - 每个节点覆盖 zh-CN / zh-HK / en 三语且文案非空
 * - 三语 locale 的 key 集合奇偶一致
 */
import { describe, it, expect } from "bun:test";

import metadataContent from "./metadata.content";

/** 翻译节点在运行时展开为 { nodeType, translation } 结构。 */
type TranslationNode = {
  nodeType: string;
  translation: Record<string, string>;
};

/** 应用支持的三种语言。 */
const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

describe("metadataContent（全局 SEO 三语字典）", () => {
  it("默认导出应携带注册表 key `metadata`", () => {
    expect(metadataContent.key).toBe("metadata");
  });

  it("content 应包含 title 与 description 两个翻译节点", () => {
    const content = metadataContent.content as Record<string, TranslationNode>;
    expect(Object.keys(content).toSorted()).toEqual(["description", "title"]);
    for (const field of ["title", "description"] as const) {
      expect(content[field]?.nodeType, `${field} 应为翻译节点`).toBe("translation");
    }
  });

  it("每个翻译节点应覆盖三种语言且文案非空", () => {
    const content = metadataContent.content as Record<string, TranslationNode>;
    for (const field of ["title", "description"] as const) {
      const translation = content[field]?.translation;
      expect(translation, `${field} 应有 translation 映射`).toBeDefined();
      for (const locale of LOCALES) {
        const value = translation?.[locale];
        expect(value, `${field}.${locale} 应有非空字符串值`).toBeString();
        expect((value as string).length, `${field}.${locale} 不能为空`).toBeGreaterThan(0);
      }
    }
  });

  it("每个节点的 locale key 集合应与注册表一致（奇偶一致）", () => {
    const content = metadataContent.content as Record<string, TranslationNode>;
    for (const field of ["title", "description"] as const) {
      const localeKeys = Object.keys(content[field]?.translation ?? {}).toSorted();
      expect(localeKeys, `${field} 的 locale key 集合`).toEqual([...LOCALES].toSorted());
    }
  });
});
