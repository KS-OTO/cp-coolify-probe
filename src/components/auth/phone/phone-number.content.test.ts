/**
 * auth-phone 字典内容测试。
 *
 * 校验 default export、key 注册值，并递归检查每个叶子均为三语 translation 节点。
 */
import { describe, expect, it } from "bun:test";

import authPhoneContent from "./phone-number.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };
type ContentNode = TranslationNode | Record<string, ContentNode>;

/** 递归校验 content 结构：普通对象只允许嵌套对象或三语 translation 叶子 */
function assertContentShape(node: ContentNode, path: string) {
  if (node !== null && typeof node === "object" && "nodeType" in node) {
    const translation = (node as TranslationNode).translation;
    expect(Object.keys(translation).toSorted(), `${path} 缺少三语`).toEqual(["en", "zh-CN", "zh-HK"]);
    for (const locale of ["zh-CN", "zh-HK", "en"] as const) {
      expect(typeof translation[locale], `${path}[${locale}] 应为字符串`).toBe("string");
      expect((translation[locale] as string).length, `${path}[${locale}] 为空`).toBeGreaterThan(0);
    }
    return;
  }
  expect(node, `${path} 应为 translation 节点或嵌套对象`).toBeTypeOf("object");
  for (const [key, child] of Object.entries(node as Record<string, ContentNode>)) {
    assertContentShape(child, `${path}.${key}`);
  }
}

describe("auth-phone content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(authPhoneContent.key).toBe("auth-phone");
  });

  it("content 为三语 translation 节点", () => {
    assertContentShape(authPhoneContent.content as ContentNode, "content");
  });

  it("覆盖绑定全流程与错误码文案", () => {
    const keys = Object.keys(authPhoneContent.content).toSorted();
    expect(keys).toEqual(
      expect.arrayContaining([
        "title",
        "description",
        "currentLabel",
        "notBound",
        "bindTitle",
        "sendCode",
        "resend",
        "verify",
        "codeSent",
        "bound",
        "errInvalidPhone",
        "errInvalidCode",
        "errExpired",
        "errTooManyAttempts",
        "errPhoneExists",
        "errChannelUnavailable",
        "errGeneric",
      ]),
    );
  });
});
