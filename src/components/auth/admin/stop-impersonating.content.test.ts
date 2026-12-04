import { describe, expect, it } from "bun:test";

import adminImpersonationContent from "./stop-impersonating.content";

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

describe("admin-impersonation content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminImpersonationContent.key).toBe("admin-impersonation");
  });

  it("全部文案为三语 translation 节点", () => {
    assertContentShape(adminImpersonationContent.content as ContentNode, "content");
  });

  it("顶层 key 集合稳定（banner / 按钮 / 结果）", () => {
    expect(Object.keys(adminImpersonationContent.content).toSorted()).toEqual([
      "banner",
      "stopFailed",
      "stopImpersonating",
      "stopped",
    ]);
  });
});
