/**
 * semantic 字典内容测试
 *
 * 校验 default export、key 注册表值；三语 key 集合完全一致且值非空，
 * 防止新增 key 漏翻译导致语言切换后回退默认语言。
 */
import { describe, it, expect } from "bun:test";

import semanticContent from "./semantic.content";

const dict = semanticContent.content as unknown as {
  nodeType: string;
  translation: Record<string, Record<string, string>>;
};

describe("semantic.content 字典", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(semanticContent).toBeDefined();
    expect(semanticContent.key).toBe("semantic");
  });

  it("包含三语翻译", () => {
    expect(dict.nodeType).toBe("translation");
    expect(Object.keys(dict.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
  });

  it("三个语言 key 集合完全一致且值非空（无缺失/多余）", () => {
    const [zhCN, zhHK, en] = [dict.translation["zh-CN"], dict.translation["zh-HK"], dict.translation["en"]];
    expect(Object.keys(zhCN).toSorted()).toEqual(Object.keys(en).toSorted());
    expect(Object.keys(zhHK).toSorted()).toEqual(Object.keys(en).toSorted());
    for (const key of Object.keys(en)) {
      expect(zhCN[key]?.length, `zh-CN[${key}] 为空`).toBeGreaterThan(0);
      expect(zhHK[key]?.length, `zh-HK[${key}] 为空`).toBeGreaterThan(0);
      expect(en[key]?.length, `en[${key}] 为空`).toBeGreaterThan(0);
    }
  });

  it("覆盖全部默认文案 key", () => {
    const en = dict.translation["en"];
    for (const key of [
      "semantic.emptyTitle",
      "semantic.emptyDescription",
      "semantic.noResultTitle",
      "semantic.noResultDescription",
      "semantic.forbiddenTitle",
      "semantic.forbiddenDescription",
      "semantic.errorTitle",
      "semantic.errorDescription",
      "semantic.loading",
      "semantic.retry",
      "semantic.statusRunning",
      "semantic.statusError",
      "semantic.statusDisabled",
      "semantic.statusPending",
      "semantic.statusSuccess",
    ]) {
      expect(en[key], `缺少 en key: ${key}`).toBeTruthy();
    }
  });
});
