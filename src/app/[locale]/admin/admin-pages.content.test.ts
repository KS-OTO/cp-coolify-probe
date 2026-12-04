/**
 * admin-pages 字典内容测试
 *
 * 校验 default export、key 注册表值；三语 key 集合完全一致且值非空，
 * 防止新增 key 漏翻译导致语言切换后回退默认语言。
 */
import { describe, it, expect } from "bun:test";

import adminPagesContent from "./admin-pages.content";

const dict = adminPagesContent.content as unknown as {
  nodeType: string;
  translation: Record<string, Record<string, string>>;
};

describe("admin-pages.content 字典", () => {
  it("使用 default export 且 key 为注册表值", () => {
    expect(adminPagesContent).toBeDefined();
    expect(adminPagesContent.key).toBe("admin-pages");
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

  it("覆盖全部共享文案 key", () => {
    const en = dict.translation["en"];
    for (const key of [
      "admin-pages.loading",
      "admin-pages.queryFailed",
      "admin-pages.search",
      "admin-pages.all",
      "admin-pages.allRoles",
      "admin-pages.previousPage",
      "admin-pages.nextPage",
      "admin-pages.cancel",
      "admin-pages.saving",
      "admin-pages.resetting",
      "admin-pages.deleting",
      "admin-pages.orgNameRequired",
      "admin-pages.providerIdRequired",
      "admin-pages.providerNameRequired",
      "admin-pages.clientIdRequired",
      "admin-pages.discoveryUrlRequired",
      "admin-pages.authorizationUrlRequired",
      "admin-pages.tokenUrlRequired",
      "admin-pages.urlSchemeInvalid",
      "admin-pages.keepBlankUnchanged",
      "admin-pages.detail",
      "admin-pages.detailDescription",
      "admin-pages.copy",
      "admin-pages.copied",
      "admin-pages.copyFailed",
      "admin-pages.close",
    ]) {
      expect(en[key], `缺少 en key: ${key}`).toBeTruthy();
    }
  });
});
