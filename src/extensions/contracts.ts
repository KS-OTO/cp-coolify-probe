/**
 * 扩展契约（模板层，导出面）
 *
 * 内部层（src/extensions/internal/**）经边界层接线文件（src/extensions/*.ts）
 * 向模板层注册扩展；导出管道以"占位替换"保证开源面编译完整、行为完整。
 *
 * 分层规则见 .agents/skills/business-layering-skill/SKILL.md 与
 * docs/后端全栈规划/内部开源双仓库治理方案.md §4.5。
 */
import type { ComponentType } from "react";

import type { RouteConfig } from "@/config/types";

/**
 * 用户详情页扩展 tab 契约（模板层定义，内部层实现注册）。
 */
export interface UserDetailTab {
  /** TabsTrigger value（唯一） */
  value: string;
  /** tab 显示文案（v1 直出文案；三语化随内部 content 演进） */
  label: string;
  /** 面板组件：接收用户 id，自行取数 */
  component: ComponentType<{ userId: string }>;
}

/**
 * 导航菜单扩展契约：向指定父路径注入内部菜单项。
 */
export interface NavExtension {
  /** 注入目标的父路径（如 "/admin"）；未命中父路径的扩展被忽略 */
  parentPath: string;
  /** 注入的菜单项（RouteConfig 子集，icon 为 lucide 名称字符串） */
  items: RouteConfig[];
}

/**
 * 合并导航扩展到基础路由树（模板层纯函数）。
 *
 * 按 parentPath 匹配基础树节点，将扩展 items 追加到其 routes 末尾；
 * 未命中父路径的扩展被忽略（不抛错——导出面注册为空时天然无扩展）。
 *
 * @param base - 基础路由树（不可变输入，返回新树）
 * @param extensions - 边界层接线导出的扩展列表（开源占位为空数组）
 * @returns 合并后的路由树（无扩展时返回原引用）
 */
export function mergeNavExtensions(
  base: RouteConfig,
  extensions: readonly NavExtension[],
): RouteConfig {
  if (extensions.length === 0) return base;

  // parentPath === base.path → 挂顶层（如 /admin 侧边栏一级入口）
  const topExtensions = extensions.filter((e) => e.parentPath === base.path);
  const childExtensions = extensions.filter((e) => e.parentPath !== base.path);

  const mergeIntoRoutes = (routes: RouteConfig[] | undefined): RouteConfig[] | undefined => {
    if (!routes) return routes;
    let changed = false;
    const next: RouteConfig[] = routes.map((route) => {
      const extension = childExtensions.find((e) => e.parentPath === route.path);
      const childRoutes = route.routes ? mergeIntoRoutes(route.routes) : undefined;
      if (!extension && childRoutes === route.routes) return route;
      changed = true;
      const routes2 = extension ? [...(childRoutes ?? []), ...extension.items] : childRoutes;
      if (routes2 === undefined) return { ...route };
      return { ...route, routes: routes2 };
    });
    return changed ? next : routes;
  };

  const mergedRoutes = mergeIntoRoutes(base.routes);
  // ⚠️ 空数组是真值：必须判 length，否则未命中也返回新引用（语义=返回原树）
  const withTop =
    topExtensions.length > 0
      ? [...(mergedRoutes ?? []), ...topExtensions.flatMap((e) => e.items)]
      : mergedRoutes;
  if (!withTop) return base;
  return withTop === base.routes ? base : { ...base, routes: withTop };
}
