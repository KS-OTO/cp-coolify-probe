/**
 * admin-sms 字典内容测试。
 *
 * 校验 default export、key 注册值，并递归检查每个叶子均为三语 translation 节点
 * （zh-CN / zh-HK / en 奇偶一致）。
 */
import { describe, expect, it } from "bun:test";

import adminSmsContent from "./sms.content";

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

describe("admin-sms content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminSmsContent.key).toBe("admin-sms");
  });

  it("content 为三语 translation 节点", () => {
    assertContentShape(adminSmsContent.content as ContentNode, "content");
  });

  it("覆盖表单字段、场景与错误码文案", () => {
    const keys = Object.keys(adminSmsContent.content);
    expect(keys).toEqual(
      expect.arrayContaining([
        "title",
        "description",
        "listTitle",
        "fieldName",
        "fieldEndpoint",
        "fieldAccessKeyId",
        "fieldSecret",
        "fieldSecretHint",
        "fieldSignName",
        "fieldTemplateCode",
        "fieldScenario",
        "fieldMethod",
        "fieldPriority",
        "scenarioLogin",
        "scenarioVerify",
        "scenarioChangePhone",
        "scenarioReset",
        "testSend",
        "delete",
        "deleteConfirmTitle",
        "deleteConfirmDescription",
        "errNoActiveProvider",
        "errProviderRejected",
        "errRateLimited",
        "errCredential",
      ]),
    );
  });
});
