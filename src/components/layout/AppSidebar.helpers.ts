import { toNavMainItems, type NavMainItem } from "@/components/layout/nav-main.helpers";
import { adminRouteConfig, dashboardRouteConfig } from "@/config/routes";
import type { LayoutType, RouteConfig } from "@/config/types";
import { navExtensions } from "@/extensions/admin-nav";
import { mergeNavExtensions } from "@/extensions/contracts";

/**
 * 解析布局路由配置源（菜单与面包屑的唯一数据源）。
 *
 * admin 布局合并内部层导航扩展（导出面扩展为空注册）——所有消费
 * `adminRouteConfig` 的渲染面（AppSidebar 菜单 / SidebarLayout 面包屑）必须
 * 经本函数取数：各自直取原始配置会造成扩展菜单「侧边栏可见、面包屑不识别」
 * 的接缝分叉（2026-09-21 测试完整性排查发现的同类缺陷）。
 *
 * @param layoutType - 布局类型
 * @returns 合并扩展后的路由树（dashboard 布局即原始配置）
 */
export function resolveRouteConfig(layoutType: LayoutType): RouteConfig {
  const raw = layoutType === "admin" ? adminRouteConfig : dashboardRouteConfig;
  return layoutType === "admin" ? mergeNavExtensions(raw, navExtensions) : raw;
}

/** 正则元字符转义（路径含 . + ( ) 等字符时防误匹配） */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 在路由配置树中查找当前路径的匹配链（支持 :id 动态段）。
 *
 * @param routes - 路由配置数组
 * @param pathname - 当前路径（无 locale 前缀）
 * @returns 从根到匹配节点的路由链；未匹配返回空数组
 */
export function findRouteTrail(routes: RouteConfig[], pathname: string): RouteConfig[] {
  for (const route of routes) {
    if (!route.path) continue;
    const pattern = escapeRegExp(route.path).replaceAll(/\/:\w+/g, "/[^/]+");
    if (new RegExp(`^${pattern}$`).test(pathname)) return [route]; // nosemgrep: detect-non-literal-regexp —— pattern 经 escapeRegExp 且来自静态路由配置
    if (route.routes?.length) {
      const childTrail = findRouteTrail(route.routes, pathname);
      if (childTrail.length > 0) return [route, ...childTrail];
    }
  }
  return [];
}

/**
 * 递归翻译路由配置中的 name（读取 intlayer 布局字典）。
 *
 * @param routes - 路由配置数组
 * @param translate - key → 当前语言文本的映射函数
 * @returns 翻译后的路由配置
 */
export function translateRoutes(
  routes: RouteConfig[],
  translate: (key: string) => string | undefined,
): RouteConfig[] {
  return routes.map((route) => {
    const result: RouteConfig = { path: route.path };
    if (route.name) result.name = translate(route.name) ?? route.name;
    if (route.icon) result.icon = route.icon;
    if (route.hideInMenu !== undefined) result.hideInMenu = route.hideInMenu;
    if (route.requiresAdmin !== undefined) result.requiresAdmin = route.requiresAdmin;
    if (route.permission !== undefined) result.permission = route.permission;
    if (route.isGroup !== undefined) result.isGroup = route.isGroup;
    if (route.routes) result.routes = translateRoutes(route.routes, translate);
    return result;
  });
}

/** 判断单条路由是否被菜单过滤（手动隐藏 / 管理员限定 / 权限点缺失） */
function isRouteHidden(
  route: RouteConfig,
  isAdmin: boolean,
  granted: ReadonlySet<string> | null,
): boolean {
  if (route.hideInMenu) return true;
  if (route.requiresAdmin && !isAdmin) return true;
  // P2-10：权限点不在可访问集合内即隐藏（granted 为 null 表示不按权限点过滤）
  return route.permission !== undefined && granted !== null && !granted.has(route.permission);
}

/**
 * 复制一条可见路由并递归其子项。
 *
 * 权限过滤模式下：纯分组（`isGroup`）的子项全被隐藏时整组丢弃（避免空壳
 * 菜单）；有页面的路由即使子项全隐藏也保留自身——子项多为 `hideInMenu` 的
 * 详情页，丢弃会连带失去父级入口（A12 「APP 业务」分组的真实回归）。
 */
function filterSingleRoute(
  route: RouteConfig,
  isAdmin: boolean,
  granted: ReadonlySet<string> | null,
): RouteConfig | null {
  const filtered: RouteConfig = { path: route.path };
  if (route.name !== undefined) filtered.name = route.name;
  if (route.icon !== undefined) filtered.icon = route.icon;
  if (route.isGroup !== undefined) filtered.isGroup = route.isGroup;
  if (!route.routes) return filtered;
  const children = filterRoutesByAccess(route.routes, isAdmin, granted);
  if (children.length > 0) {
    filtered.routes = children;
    return filtered;
  }
  return route.isGroup === true ? null : filtered;
}

/** 递归过滤实现（权限集合预构建，避免逐层重建 Set） */
function filterRoutesByAccess(
  routes: RouteConfig[],
  isAdmin: boolean,
  granted: ReadonlySet<string> | null,
): RouteConfig[] {
  const result: RouteConfig[] = [];
  for (const route of routes) {
    if (isRouteHidden(route, isAdmin, granted)) continue;
    const filtered = filterSingleRoute(route, isAdmin, granted);
    if (filtered) result.push(filtered);
  }
  return result;
}

/**
 * 递归过滤菜单：隐藏 hideInMenu 项；按 isAdmin 过滤 requiresAdmin 项；
 * 按可访问权限集合过滤带 `permission` 的项（P2-10）。
 *
 * 分组节点（`routes` 非空）的子项全部被过滤时不保留该分组，避免渲染
 * 「展开却没有条目」的空壳菜单。
 *
 * @param routes - 路由配置数组
 * @param isAdmin - 当前用户是否 admin
 * @param grantedPermissions - 服务端算出的可访问权限点集合；省略表示不按
 *   权限点过滤（用户前台等既有调用面行为不变）
 * @returns 过滤后的路由配置
 */
export function filterVisibleRoutes(
  routes: RouteConfig[],
  isAdmin: boolean,
  grantedPermissions?: readonly string[],
): RouteConfig[] {
  const granted = grantedPermissions ? new Set(grantedPermissions) : null;
  return filterRoutesByAccess(routes, isAdmin, granted);
}

/**
 * 解析菜单基础配置：管理员在用户前台动态注入「管理后台」入口。
 *
 * @param layoutType - 布局类型（决定菜单源）
 * @param isAdmin - 是否为管理员
 * @param baseConfig - 布局类型对应的基础路由配置
 * @returns 最终用于菜单渲染的路由配置
 */
export function resolveMenuConfig(
  layoutType: LayoutType,
  isAdmin: boolean,
  baseConfig: RouteConfig,
): RouteConfig {
  if (layoutType === "dashboard" && isAdmin) {
    return {
      path: "/dashboard",
      routes: [
        ...(baseConfig.routes ?? []),
        { path: "/admin", name: "nav.admin", icon: "layout-dashboard", requiresAdmin: true },
      ],
    };
  }
  return baseConfig;
}

/**
 * 翻译 + 过滤 + 转 NavMainItem 列表（菜单渲染数据管线）。
 *
 * @param config - 解析后的路由配置
 * @param isAdmin - 是否为管理员（控制 requiresAdmin 过滤）
 * @param translate - key → 当前语言文本的映射函数
 * @param grantedPermissions - 可访问权限点集合（P2-10；省略不按权限点过滤）
 * @returns NavMain 菜单项列表
 */
export function buildNavItems(
  config: RouteConfig,
  isAdmin: boolean,
  translate: (key: string) => string | undefined,
  grantedPermissions?: readonly string[],
): NavMainItem[] {
  const translated = translateRoutes(config.routes ?? [], translate);
  const visible = filterVisibleRoutes(translated, isAdmin, grantedPermissions);
  return toNavMainItems(visible);
}
