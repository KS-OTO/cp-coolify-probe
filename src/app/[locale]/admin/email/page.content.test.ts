import { describe, expect, it } from "bun:test";

import adminEmailContent from "./page.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };
type ContentNode = TranslationNode | Record<string, ContentNode>;

function assertTranslations(node: ContentNode, path: string): void {
  if ("nodeType" in node && node.nodeType === "translation") {
    expect(Object.keys(node.translation).toSorted(), `${path} 缺少三语`).toEqual(["en", "zh-CN", "zh-HK"]);
    for (const locale of ["zh-CN", "zh-HK", "en"]) {
      expect(node.translation[locale], `${path}.${locale} 应为非空字符串`).toBeTypeOf("string");
      expect(String(node.translation[locale]).length).toBeGreaterThan(0);
    }
    return;
  }
  for (const [key, child] of Object.entries(node)) assertTranslations(child, `${path}.${key}`);
}

describe("admin-email dictionary", () => {
  it("注册 admin-email key 并提供完整三语叶子", () => {
    expect(adminEmailContent.key).toBe("admin-email");
    assertTranslations(adminEmailContent.content as ContentNode, "content");
  });
});
