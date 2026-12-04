import { describe, expect, it } from "bun:test";

import dictModule from "./announcement-bar.content";

const dict = dictModule.content as unknown as {
  nodeType: string;
  translation: Record<string, Record<string, string>>;
};

describe("announcement-bar.content 字典", () => {
  it("包含三语翻译", () => {
    expect(dict.nodeType).toBe("translation");
    expect(Object.keys(dict.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
  });

  it("三个语言 key 集合完全一致（无缺失/多余）", () => {
    const [zhCN, zhHK, en] = [dict.translation["zh-CN"], dict.translation["zh-HK"], dict.translation["en"]];
    expect(Object.keys(zhCN).toSorted()).toEqual(Object.keys(en).toSorted());
    expect(Object.keys(zhHK).toSorted()).toEqual(Object.keys(en).toSorted());
  });
});
