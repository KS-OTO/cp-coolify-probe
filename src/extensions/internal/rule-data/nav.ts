/**
 * 导航注入（issue #110 US-M1）：/admin 侧边栏「用户数据」一级菜单组，
 * 内含「用户规则数据」子项。
 *
 * name 使用 layout 字典 key（nav.admin.userData / nav.admin.ruleData，
 * 三语齐备），经 AppSidebar 既有翻译管线渲染——直出文案会被翻译函数
 * 置空导致菜单不可见（线上验收缺陷，勿回退）。
 *
 * 权限显隐由侧边栏既有过滤管线 + 页面服务端校验双保险（不绕过）。
 */
import type { NavExtension } from "../../contracts";

/** 「用户数据」一级菜单组（内部仓库；导出面占位替换为空注册） */
export const ruleDataNavExtension: NavExtension = {
  parentPath: "/admin",
  items: [
    {
      path: "/admin/user-data",
      name: "nav.admin.userData",
      icon: "database",
      requiresAdmin: true,
      isGroup: true,
      routes: [
        {
          path: "/admin/rule-data",
          name: "nav.admin.ruleData",
          icon: "file-text",
          requiresAdmin: true,
        },
      ],
    },
  ],
};
