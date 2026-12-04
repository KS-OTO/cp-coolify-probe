/**
 * auth-register-result 字典内容测试
 *
 * 校验 default export、key 注册表值；content 为单层 translation 节点，
 * 每个 locale 的内容对象叶子均为非空字符串，且三语 key 集合一致。
 */
import { describe, it, expect } from "bun:test";

import registerResultContent from "./register-result.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };
type ContentNode = TranslationNode | Record<string, ContentNode>;

/** 校验 locale 内容对象：叶子均为非空字符串 */
function assertLocaleContent(value: unknown, path: string) {
  expect(value, `${path} 应为 locale 内容对象`).toBeTypeOf("object");
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    expect(typeof child, `${path}.${key} 应为非空字符串`).toBe("string");
    expect((child as string).length, `${path}.${key} 为空`).toBeGreaterThan(0);
  }
}

/** 递归校验 content 结构：普通对象只允许嵌套对象或三语 translation 叶子 */
function assertContentShape(node: ContentNode, path: string) {
  if (
    node !== null &&
    typeof node === "object" &&
    "nodeType" in node &&
    (node as TranslationNode).nodeType === "translation"
  ) {
    const trans = (node as TranslationNode).translation;
    expect(Object.keys(trans).toSorted(), `${path} 缺少三语`).toEqual(["en", "zh-CN", "zh-HK"]);
    const localeKeys: string[][] = [];
    for (const locale of ["zh-CN", "zh-HK", "en"] as const) {
      const value = trans[locale];
      assertLocaleContent(value, `${path}.${locale}`);
      localeKeys.push(Object.keys(value as Record<string, unknown>).toSorted());
    }
    // 三语 key 集合一致
    expect(localeKeys[1], `${path} 三语 key 集合不一致`).toEqual(localeKeys[0]);
    expect(localeKeys[2], `${path} 三语 key 集合不一致`).toEqual(localeKeys[0]);
    return;
  }
  expect(node, `${path} 应为 translation 节点或嵌套对象`).toBeTypeOf("object");
  for (const [key, child] of Object.entries(node as Record<string, ContentNode>)) {
    assertContentShape(child, `${path}.${key}`);
  }
}

describe("auth-register-result page.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(registerResultContent).toBeDefined();
    expect(registerResultContent.key).toBe("auth-register-result");
  });

  it("content 为三语 translation 节点", () => {
    assertContentShape(registerResultContent.content as ContentNode, "content");
  });

  it("顶层 key 集合与注册表一致", () => {
    const trans = (registerResultContent.content as TranslationNode).translation;
    expect(Object.keys(trans["zh-CN"] as Record<string, unknown>).toSorted()).toEqual([
      "openEmail",
      "signInNow",
      "subtitle",
      "title",
    ]);
  });
});
