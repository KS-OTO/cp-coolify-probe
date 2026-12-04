/**
 * auth-device 字典内容测试。
 *
 * 校验 default export、key 注册表值、三语 translation 节点、三语 key 集合一致，
 * 以及审批页实际消费的文案键均已落位（防止新增 key 漏翻译）。
 */
import { describe, it, expect } from "bun:test";

import deviceContent from "./device.content";

type TranslationNode = { nodeType: string; translation: Record<string, Record<string, unknown>> };

const dict = deviceContent.content as unknown as TranslationNode;

describe("auth-device page.content", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(deviceContent).toBeDefined();
    expect(deviceContent.key).toBe("auth-device");
  });

  it("content 为三语 translation 节点", () => {
    expect(dict.nodeType).toBe("translation");
    expect(Object.keys(dict.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
  });

  it("三语 key 集合完全一致，叶子均为非空字符串", () => {
    const [zhCN, zhHK, en] = [dict.translation["zh-CN"], dict.translation["zh-HK"], dict.translation.en];
    expect(Object.keys(zhHK).toSorted()).toEqual(Object.keys(zhCN).toSorted());
    expect(Object.keys(en).toSorted()).toEqual(Object.keys(zhCN).toSorted());
    for (const [locale, copy] of Object.entries(dict.translation)) {
      for (const [key, value] of Object.entries(copy)) {
        expect(typeof value, `${locale}.${key} 应为字符串`).toBe("string");
        expect((value as string).length, `${locale}.${key} 为空`).toBeGreaterThan(0);
      }
    }
  });

  it("覆盖审批页实际消费的文案键", () => {
    for (const key of [
      "title",
      "subtitle",
      "loginRequiredTitle",
      "loginRequiredDescription",
      "clientIdLabel",
      "clientIdUnknown",
      "scopeLabel",
      "scopeEmpty",
      "statusLabel",
      "statusPending",
      "expiredCode",
      "alreadyProcessed",
      "notAuthorized",
      "verifyCodeFailed",
      "approveFailed",
      "denyFailed",
    ]) {
      expect(dict.translation["zh-CN"][key], `缺少 zh-CN key: ${key}`).toBeTruthy();
    }
  });
});
