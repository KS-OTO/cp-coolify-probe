/**
 * 导航注入：防护配置详情（A14）。
 *
 * 身份收敛后不再有「APP 业务」菜单组；A14 作为「用户与组织」组的隐藏路由登记，
 * 保证 `findRouteTrail` 能生成「首页 / 用户与组织 / 防护配置」面包屑。
 */
import type { NavExtension } from "../../contracts";

/** 防护配置详情隐藏路由 */
export const policiesNavExtension: NavExtension = {
  parentPath: "/admin/users-organizations",
  items: [
    {
      path: "/admin/policies/:policyId",
      name: "nav.admin.policyDetail",
      icon: "shield-check",
      requiresAdmin: true,
      hideInMenu: true,
    },
  ],
};
