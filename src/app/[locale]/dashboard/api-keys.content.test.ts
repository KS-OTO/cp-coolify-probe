/**
 * api-keys 字典内容测试（dashboard 用户侧）
 *
 * 校验 default export、key 注册表值；递归检查每个叶子均为三语 translation 节点且奇偶一致。
 */
import { describe, it, expect } from "bun:test";

import apiKeysContent from "./api-keys.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };
type ContentNode = TranslationNode | Record<string, ContentNode>;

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
    for (const locale of ["zh-CN", "zh-HK", "en"] as const) {
      expect(typeof trans[locale], `${path}[${locale}] 应为非空字符串`).toBe("string");
      expect((trans[locale] as string).length, `${path}[${locale}] 为空`).toBeGreaterThan(0);
    }
    return;
  }
  expect(node, `${path} 应为 translation 节点或嵌套对象`).toBeTypeOf("object");
  for (const [key, child] of Object.entries(node as Record<string, ContentNode>)) {
    assertContentShape(child, `${path}.${key}`);
  }
}

describe("api-keys dashboard.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(apiKeysContent).toBeDefined();
    expect(apiKeysContent.key).toBe("api-keys");
  });

  it("覆盖视图组件引用的全部字段", () => {
    const content = apiKeysContent.content;
    for (const key of ["actionRevoke", "confirmRevokeTitle", "confirmRevokeDesc", "cancel", "revoking"]) {
      expect(content, `缺少视图引用的字段 ${key}`).toHaveProperty(key);
    }
  });

  it("content 结构满足三语奇偶校验", () => {
    assertContentShape(apiKeysContent.content, "api-keys");
  });
});
