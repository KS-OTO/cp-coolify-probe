/**
 * 声明式路由配置类型。
 *
 * 用于驱动 shadcn sidebar 侧边栏菜单、面包屑导航的路由数据。
 *
 * @remarks
 * - `path` 为必填字段，支持 `:id` 动态段
 * - `name` 对应 intlayer 字典 key，由 AppSidebar 翻译
 * - `icon` 为 lucide-react 图标名称字符串（如 "users"/"settings"），
 *   由 iconRegistry 映射渲染，禁止直接传组件（防动态注入）
 * - `routes` 嵌套子路由，支持无限层级
 */
export interface RouteConfig {
  /** 路由路径（支持 `:id` 动态段） */
  path: string;
  /** 菜单显示名称（intlayer 字典 key），省略时不显示菜单项 */
  name?: string;
  /** 菜单图标（lucide-react 图标名称字符串） */
  icon?: string;
  /** 子路由配置 */
  routes?: RouteConfig[];
  /** 是否在菜单中隐藏（详情页等不需要侧边栏入口的页面设为 true） */
  hideInMenu?: boolean;
  /** 是否需要 admin 权限（由权限过滤层消费） */
  requiresAdmin?: boolean;
  /**
   * 访问该菜单所需的权限点（RBAC 目录值，见 `permission-catalog.ts`）。
   *
   * 由服务端算出可访问权限集合后注入菜单过滤层（P2-10）：集合内不含本
   * 权限点的菜单项隐藏；缺省表示不按权限点过滤（如用户前台菜单）。
   */
  permission?: string;
  /**
   * 纯分组节点（无对应页面，仅承载子项）。
   *
   * 权限过滤模式下子项全被隐藏时，分组节点整组丢弃以避免空壳入口；
   * 缺省（含「有页面也有子项」的路由）即使子项全隐藏也保留自身。
   */
  isGroup?: boolean;
}

/**
 * 页面布局类型。
 *
 * - `admin`：Admin 后台布局（含角色守卫、管理员专用菜单）
 * - `dashboard`：用户前台布局（含认证守卫、用户菜单）
 */
export type LayoutType = "admin" | "dashboard";
