/**
 * admin-audit-action-labels 字典内容测试。
 *
 * 校验 default export、key 注册表值；递归检查每个叶子均为三语 translation 节点，
 * 并锁定资源/动词词条覆盖库内实际审计动作（P2-16）。
 */
import { describe, expect, it } from "bun:test";

import { resolveAuditActionLabel } from "./action-labels";
import adminAuditActionLabels from "./action-labels.content";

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

describe("admin-audit-action-labels", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminAuditActionLabels.key).toBe("admin-audit-action-labels");
  });

  it("content 分组仅含 resource / verb 且三语齐全", () => {
    expect(Object.keys(adminAuditActionLabels.content).toSorted()).toEqual(["resource", "verb"]);
    assertContentShape(adminAuditActionLabels.content as ContentNode, "content");
  });

  it("覆盖库内实际审计动作的资源与动词", () => {
    const resources = Object.keys(adminAuditActionLabels.content.resource).toSorted();
    expect(resources).toEqual(
      [
        "announcement",
        "apikey",
        "banner",
        "content",
        "device",
        "diagnostics",
        "email",
        "entry",
        "invitation",
        "legacy",
        "member",
        "network-policy",
        "notification",
        "oauth",
        "organization",
        "policy",
        "role",
        "rule-data",
        "sms",
        "stats",
        "system",
        "user",
      ].toSorted(),
    );
    expect(Object.keys(adminAuditActionLabels.content.verb)).toContain("force-logout");
    expect(Object.keys(adminAuditActionLabels.content.verb)).toContain("bundle-upload");
  });

  it("真实字典可解析已知动作（按 zh-CN 词条投影）", () => {
    // 字典叶子是 intlayer translation 节点，运行时由 useIntlayer 解析成字符串；
    // 单测里按 zh-CN 投影出等价词表，验证与真实词条可对齐。
    const project = (group: unknown, locale: string): Record<string, string> =>
      Object.fromEntries(
        Object.entries(group as Record<string, TranslationNode>).map(([key, node]) => [
          key,
          node.translation[locale] as string,
        ]),
      );
    const labels = {
      resource: project(adminAuditActionLabels.content.resource, "zh-CN"),
      verb: project(adminAuditActionLabels.content.verb, "zh-CN"),
    };
    expect(resolveAuditActionLabel("user.update", labels)).toBe("用户 · 更新");
    expect(resolveAuditActionLabel("announcements.update", labels)).toBe("公告 · 更新");
    expect(resolveAuditActionLabel("device.force-logout", labels)).toBe("设备 · 强制下线");
  });
});
