/**
 * 导航注入：/admin 侧边栏「APP 业务」一级菜单组（A12/A13/A14）。
 *
 * - 一级组 `/admin/app-business` 无 page.tsx（纯分组，点击不导航）；
 * - `/admin/app-accounts` 为唯一可见子项（A15~A19 未设计，空分组会留死入口）；
 * - 两条详情路由 `hideInMenu` 不进侧栏，但必须登记，`findRouteTrail`
 *   才能为 A13/A14 生成「首页 / APP 业务 / …」面包屑。
 *
 * name 一律使用 layout 字典 key（`nav.admin.*`，三语齐备）——直出文案会被
 * 翻译管线置空导致菜单不可见（线上验收缺陷，勿回退）。
 */
import type { NavExtension } from "../../contracts";

/** 「APP 业务」一级菜单组（A12 可见 + A13/A14 隐藏路由） */
export const appBusinessNavExtension: NavExtension = {
  parentPath: "/admin",
  items: [
    {
      path: "/admin/app-business",
      name: "nav.admin.groupAppBusiness",
      icon: "shield",
      requiresAdmin: true,
      isGroup: true,
      routes: [
        {
          path: "/admin/app-accounts",
          name: "nav.admin.appAccounts",
          icon: "users",
          requiresAdmin: true,
          routes: [
            {
              path: "/admin/app-accounts/:accountId",
              name: "nav.admin.appAccountDetail",
              icon: "id-card",
              requiresAdmin: true,
              hideInMenu: true,
            },
          ],
        },
        {
          path: "/admin/policies/:policyId",
          name: "nav.admin.policyDetail",
          icon: "shield-check",
          requiresAdmin: true,
          hideInMenu: true,
        },
      ],
    },
  ],
};
