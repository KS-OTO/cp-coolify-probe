import type { RouteConfig } from "./types";

/**
 * 用户前台（Dashboard）路由配置（shadcn sidebar 数据驱动菜单）。
 *
 * 管理员用户会由 AppSidebar 动态注入 `/admin` 管理后台入口。
 *
 * @remarks
 * - `name` 字段为 intlayer 字典 key，由 AppSidebar 翻译
 * - U08 安全中心聚合壳：设置组收敛为子路由（资料/安全/偏好/绑定/API Keys）
 */
export const dashboardRouteConfig: RouteConfig = {
  path: "/dashboard",
  routes: [
    {
      path: "/dashboard",
      name: "nav.dashboard.home",
      icon: "layout-dashboard",
    },
    {
      // A-31：组织与待处理邀请在站内的唯一入口（官方 organizationPlugin
      // viewPaths.settings.organizations 对应页；角标由 AppSidebar 渲染）
      path: "/dashboard/settings/organizations",
      name: "nav.dashboard.organizations",
      icon: "network",
    },
    {
      path: "/dashboard/settings",
      name: "nav.dashboard.settings",
      icon: "settings",
      routes: [
        {
          path: "/dashboard/settings/account",
          name: "nav.dashboard.settingsProfile",
          icon: "user-round",
        },
        {
          path: "/dashboard/settings/security",
          name: "nav.dashboard.settingsSecurity",
          icon: "shield-check",
        },
        {
          path: "/dashboard/settings/preferences",
          name: "nav.dashboard.settingsPreferences",
          icon: "sliders-horizontal",
        },
        {
          // A-68 去重：API Keys 原是「一级菜单 + 设置组子项 + 用户菜单 + 安全卡」
          // 四处入口；侧边栏只保留设置组内这一条（一级项删除），用户菜单与安全
          // 设置卡的入口由 W2 在 settings 统一 Tab 侧收敛
          path: "/dashboard/settings/api-keys",
          name: "nav.dashboard.settingsApiKeys",
          icon: "key-square",
        },
      ],
    },
  ],
};
