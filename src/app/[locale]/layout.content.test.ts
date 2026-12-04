/**
 * 布局字典内容测试
 *
 * 校验三语 key 完整性（与 intlayer:validate 互补的静态检查），
 * 防止新增 key 漏翻译导致语言切换后回退默认语言。
 */
import { describe, it, expect } from "bun:test";

import layoutContent from "./layout.content";

const dict = layoutContent.content as unknown as {
  nodeType: string;
  translation: Record<string, Record<string, string>>;
};

describe("layout.content 字典", () => {
  it("包含三语翻译", () => {
    expect(dict.nodeType).toBe("translation");
    expect(Object.keys(dict.translation).toSorted()).toEqual(["en", "zh-CN", "zh-HK"]);
  });

  it("三个语言 key 集合完全一致（无缺失/多余）", () => {
    const [zhCN, zhHK, en] = [dict.translation["zh-CN"], dict.translation["zh-HK"], dict.translation["en"]];
    expect(Object.keys(zhCN).toSorted()).toEqual(Object.keys(en).toSorted());
    expect(Object.keys(zhHK).toSorted()).toEqual(Object.keys(en).toSorted());
  });

  it("覆盖所有导航菜单 key", () => {
    const zhCN = dict.translation["zh-CN"];
    for (const key of [
      "nav.admin.dashboard",
      "nav.admin.groupUsersOrgs",
      "nav.admin.groupAuthSecurity",
      "nav.admin.groupOperations",
      "nav.admin.groupSystem",
      "nav.admin.users",
      "nav.admin.userDetail",
      "nav.admin.roles",
      "nav.admin.roleDetail",
      "nav.admin.organizations",
      "nav.admin.oauthProviders",
      "nav.admin.loginLog",
      "nav.admin.operationLog",
      "nav.dashboard.home",
      "nav.dashboard.settings",
      "nav.admin",
      "layout.breadcrumb.home",
      "layout.sidebar.nav",
      "layout.sidebar.toggle",
      "layout.sidebar.title",
      "layout.sidebar.description",
      "layout.header.home",
      "layout.header.announcements",
      "layout.header.login",
      "layout.header.enterDashboard",
      "layout.header.logout",
      "layout.header.user",
      "layout.userMenu.settings",
      "layout.userMenu.logout",
      "layout.userMenu.logoutFailed",
      "layout.footer.copyright",
      "layout.theme.light",
      "layout.theme.dark",
    ]) {
      expect(zhCN[key], `缺少 zh-CN key: ${key}`).toBeTruthy();
    }
  });
});
