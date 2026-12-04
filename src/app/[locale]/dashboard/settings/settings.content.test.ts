/**
 * 个人设置组字典内容测试
 *
 * 校验字典声明结构（`export default` + key 与注册表一致）、三语 key 完整性
 * 与奇偶一致性（与 intlayer:validate 互补的静态检查），防止新增 key 漏翻译。
 */
import { describe, it, expect } from "bun:test";

import content from "./settings.content";

const dict = content.content as unknown as {
  nodeType: string;
  translation: Record<string, Record<string, string>>;
};

describe("settings 字典", () => {
  it("key 与注册表一致", () => {
    expect(content.key).toBe("settings");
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

  it("覆盖布局 / 统一 Tab / 偏好页 / 最近登录实际消费字段（v2.2：官方组件替换后 profile 等 key 已删除）", () => {
    const zhCN = dict.translation["zh-CN"];
    for (const key of [
      // layout
      "title",
      "subtitle",
      "loadingLabel",
      // tabs（A-75 统一 Tab 导航）
      "tabAccount",
      "tabSecurity",
      "tabOrganizations",
      "tabPreferences",
      "tabApiKeys",
      // preferences（U04 + A-29 语言写入失败提示）
      "prefLanguageTitle",
      "prefLanguageDesc",
      "prefLanguageLabel",
      "prefLanguagePlaceholder",
      "prefLocaleSaveFailed",
      "prefTimezoneSaveFailed",
      "prefTimezoneTitle",
      "prefTimezoneDesc",
      "prefTimezoneLabel",
      "prefTimezonePlaceholder",
      // recentLogins（A-70 最近登录自助视图）
      "recentLoginsTitle",
      "recentLoginsEmpty",
      "recentLoginsFailed",
      "recentLoginsUnknownDevice",
      "recentLoginsResultSuccess",
      "recentLoginsResultFailed",
    ]) {
      expect(zhCN[key], `缺少 zh-CN key: ${key}`).toBeTruthy();
    }
  });

  it("不再包含已废弃的主题/时区占位 key（主题入口收敛到用户按钮，时区已真实化）", () => {
    const en = dict.translation.en;
    for (const key of [
      "prefTimezoneComingSoon",
      "prefThemeTitle",
      "prefThemeDesc",
      "prefThemeLabel",
      "prefThemePlaceholder",
      "themeLight",
      "themeDark",
      "themeSystem",
    ]) {
      expect(en[key], `多余 zh/en key: ${key}`).toBeFalsy();
    }
  });
});
