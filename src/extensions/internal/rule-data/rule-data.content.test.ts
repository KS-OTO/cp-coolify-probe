/**
 * 规则数据三语字典断言（结构 + key 唯一 + 三语齐备）。
 */
import { describe, expect, it } from "bun:test";

import ruleDataAdminContent from "./rule-data.content";

describe("rule-data-admin 字典", () => {
  it("key 为 rule-data-admin（全局唯一命名域）", () => {
    expect(ruleDataAdminContent.key).toBe("rule-data-admin");
  });

  it("三语内容齐备（zh-CN/zh-HK/en）", () => {
    const content = ruleDataAdminContent.content as unknown as Record<string, unknown>;
    for (const [key, node] of Object.entries(content)) {
      const serialized = JSON.stringify(node);
      for (const locale of ["zh-CN", "zh-HK", "en"]) {
        expect(serialized, `${key} 缺少 ${locale}`).toContain(locale);
      }
      void key;
    }
  });

  it("覆盖视图所需全部文案键", () => {
    const content = ruleDataAdminContent.content as unknown as Record<string, unknown>;
    for (const key of [
      "title",
      "statFiles",
      "statUsers",
      "statBytes",
      "filterNameLabel",
      "colName",
      "colUser",
      "colSize",
      "colVersion",
      "colLines",
      "colUpdatedAt",
      "colActions",
      "actionPreview",
      "actionDownload",
      "actionRemove",
      "empty",
      "emptyFiltered",
      "loadMore",
      "retry",
      "errorLoad",
      "errorDownload",
      "errorPreview",
      "errorRemove",
      "previewTruncated",
      "removeTitle",
      "removeHint",
      "removeInputLabel",
      "cancel",
      "toastRemoved",
    ]) {
      expect(content[key], `${key} 缺失`).toBeDefined();
    }
  });
});
