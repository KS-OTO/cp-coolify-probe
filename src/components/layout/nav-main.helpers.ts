import type { RouteConfig } from "@/config/types";

/**
 * 侧边栏主菜单项（sidebar-08 NavMain 结构：可折叠子菜单 + ChevronRight 动作）。
 *
 * @param route - 路由配置（name 已翻译、icon 经 iconRegistry 解析）
 * @param isActive - 当前路径是否匹配（决定默认展开）
 */
export interface NavMainItem {
  /** 显示名（已翻译） */
  title: string;
  /** 目标路径（无 locale 前缀） */
  url: string;
  /** 图标名（iconRegistry 白名单） */
  icon?: string;
  /** 当前是否激活 */
  isActive?: boolean;
  /** 子菜单项 */
  items?: { title: string; url: string }[];
}

/** 将 RouteConfig 树转换为 NavMainItem（翻译已在调用方完成） */
export function toNavMainItems(routes: RouteConfig[]): NavMainItem[] {
  return routes.map((route) => {
    const item: NavMainItem = {
      title: route.name ?? route.path ?? "",
      url: route.path ?? "",
    };
    if (route.icon !== undefined) item.icon = route.icon;
    if (route.routes?.length) item.items = toNavMainItems(route.routes);
    return item;
  });
}
