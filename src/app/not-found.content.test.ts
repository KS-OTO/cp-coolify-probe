/**
 * 全局 404 兜底页字典内容测试
 *
 * 校验字典声明结构（`export default` + key 与注册表一致）、三语 key 完整性
 * 与奇偶一致性（与 intlayer:validate 互补的静态检查），防止新增 key 漏翻译。
 */
import { describe, it, expect } from "bun:test";

import content from "./not-found.content";

const dict = content.content as unknown as {
  nodeType: string;
  translation: Record<string, Record<string, string>>;
};

describe("not-found 字典", () => {
  it("key 与注册表一致", () => {
    expect(content.key).toBe("not-found");
  });

  it("包含三语翻译", () => {
    expect(dict.nodeType).toBe("translation");
    expect(Object.keys(dict.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
  });

  it("三个语言 key 集合完全一致（无缺失/多余）", () => {
    const [zhCN, zhHK, en] = [dict.translation["zh-CN"], dict.translation["zh-HK"], dict.translation["en"]];
    expect(Object.keys(zhCN).toSorted()).toEqual(Object.keys(en).toSorted());
    expect(Object.keys(zhHK).toSorted()).toEqual(Object.keys(en).toSorted());
  });

  it("覆盖 404 页实际消费字段", () => {
    const zhCN = dict.translation["zh-CN"];
    // 2026-08 体验审查重设计：状态标签/标题/描述/主次操作/支持提示
    for (const key of ["statusLabel", "title", "description", "backHome", "goDashboard", "supportHint"]) {
      expect(zhCN[key], `缺少 zh-CN key: ${key}`).toBeTruthy();
    }
  });
});
