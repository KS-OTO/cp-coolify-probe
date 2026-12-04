/**
 * auth-flows 字典内容测试
 *
 * 校验 default export、key 注册表值、三语 key 集合一致、叶子非空；
 * 并锁定本项目自增的文案分组（verifyEmail / changeEmail / deleteAccount /
 * accountDeleted / twoFactor / metadata / profile），防止某语漏键导致
 * 运行时回退英文（A-60 的验收口径）。
 */
import { describe, it, expect } from "bun:test";

import authFlowsContent from "./auth-flows.content";

type TranslationNode = { nodeType: string; translation: Record<string, unknown> };

const LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/**
 * 取指定 locale 的 key 列表。
 *
 * @param locale - locale
 * @returns 排序后的 key 数组
 */
function keysFor(locale: string): string[] {
  const translation = (authFlowsContent.content as TranslationNode).translation;
  return Object.keys(translation[locale] as Record<string, unknown>).toSorted();
}

describe("auth-flows content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(authFlowsContent).toBeDefined();
    expect(authFlowsContent.key).toBe("auth-flows");
  });

  it("content 为三语 translation 节点", () => {
    const node = authFlowsContent.content as TranslationNode;
    expect(node.nodeType).toBe("translation");
    expect(Object.keys(node.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
  });

  it("三语 key 集合完全一致（奇偶校验）", () => {
    const [zhCN, zhHK, en] = [keysFor("zh-CN"), keysFor("zh-HK"), keysFor("en")];
    expect(zhHK).toEqual(zhCN);
    expect(en).toEqual(zhCN);
  });

  it("每个 locale 的叶子均为非空字符串", () => {
    const translation = (authFlowsContent.content as TranslationNode).translation;
    for (const locale of LOCALES) {
      const entries = translation[locale] as Record<string, unknown>;
      for (const [key, value] of Object.entries(entries)) {
        expect(typeof value, `${locale}.${key} 类型`).toBe("string");
        expect((value as string).trim().length, `${locale}.${key} 为空`).toBeGreaterThan(0);
      }
    }
  });

  it("锁定自增文案分组（缺组即失败，防漏键回退英文）", () => {
    const groups = new Set(
      keysFor("zh-CN")
        .map((key) => key.slice(0, key.indexOf(".")))
        .filter((prefix) => prefix !== "metadata"),
    );
    const metadataGroups = new Set(
      keysFor("zh-CN")
        .filter((key) => key.startsWith("metadata."))
        .map((key) => key.split(".")[1]),
    );
    expect([...groups].toSorted()).toEqual([
      "accountDeleted",
      "captcha",
      "changeEmail",
      "deleteAccount",
      "profile",
      "twoFactor",
      "verifyEmail",
    ]);
    expect([...metadataGroups].toSorted()).toEqual([
      "acceptInvitation",
      "callback",
      "emailOtp",
      "error",
      "fallback",
      "magicLink",
      "magicLinkSent",
      "redirect",
      "signOut",
      "twoFactor",
      "verifyEmail",
    ]);
  });

  it("含 {{email}} / {{newEmail}} 占位的键在三语都保留占位（避免插值失效）", () => {
    const translation = (authFlowsContent.content as TranslationNode).translation;
    const templated = keysFor("zh-CN").filter((key) => key.endsWith("sentTo") || key.endsWith("sentToCurrent"));
    expect(templated.length).toBeGreaterThan(0);
    for (const locale of LOCALES) {
      const entries = translation[locale] as Record<string, string>;
      expect(entries["verifyEmail.sentTo"]).toContain("{{email}}");
      expect(entries["changeEmail.sentToCurrent"]).toContain("{{email}}");
      expect(entries["changeEmail.sentToCurrent"]).toContain("{{newEmail}}");
      expect(entries["deleteAccount.emailHint"]).toContain("{{email}}");
    }
  });
});
