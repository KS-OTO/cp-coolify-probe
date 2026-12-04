import type { RouteConfig } from "./types";

/**
 * 管理后台路由配置（shadcn sidebar 数据驱动菜单）。
 *
 * 使用声明式 `RouteConfig` 接口定义 Admin 后台的侧边栏菜单树。
 * 菜单 key（name 字段）使用 intlayer 字典 key 命名，由 AppSidebar 递归翻译。
 *
 * @remarks
 * - `icon` 使用 lucide-react 图标名称字符串（sidebar 组件内部映射渲染）
 * - 一级菜单按业务域分组：用户与组织 / 认证与安全 / 运营内容 / 系统
 * - 分组节点本身不是页面（`routes` 非空 → 侧边栏不可点击、面包屑不渲染链接）
 * - 详情页（用户详情/角色详情）设置 `hideInMenu: true`，不出现在侧边栏
 * - 菜单按服务端注入的可访问权限点过滤显隐（`permission` 字段，P2-10）；
 *   admin 拿到全量权限点，既有菜单项一律可见（无回归）
 */
export const adminRouteConfig: RouteConfig = {
  path: "/admin",
  routes: [
    {
      path: "/admin",
      name: "nav.admin.dashboard",
      icon: "layout-dashboard",
    },
    // ① 用户与组织
    {
      path: "/admin/users-organizations",
      name: "nav.admin.groupUsersOrgs",
      icon: "users",
      isGroup: true,
      routes: [
        {
          path: "/admin/users",
          name: "nav.admin.users",
          icon: "users",
          permission: "users.view",
        },
        {
          path: "/admin/users/:id",
          name: "nav.admin.userDetail",
          icon: "id-card",
          hideInMenu: true,
        },
        {
          path: "/admin/organizations",
          name: "nav.admin.organizations",
          icon: "network",
          permission: "organizations.view",
        },
        {
          path: "/admin/roles",
          name: "nav.admin.roles",
          icon: "shield-check",
          permission: "roles.view",
        },
        {
          path: "/admin/roles/:id",
          name: "nav.admin.roleDetail",
          icon: "shield-check",
          hideInMenu: true,
        },
      ],
    },
    // ② 认证与安全
    {
      path: "/admin/auth-security",
      name: "nav.admin.groupAuthSecurity",
      icon: "shield-check",
      isGroup: true,
      routes: [
        {
          path: "/admin/oauth-providers",
          name: "nav.admin.oauthProviders",
          icon: "key-round",
          permission: "oauth.view",
        },
        {
          path: "/admin/oauth-providers/:providerId/roles",
          name: "nav.admin.oauthRoleRules",
          icon: "shield-check",
          hideInMenu: true,
        },
        {
          path: "/admin/api-keys",
          name: "nav.admin.apiKeys",
          icon: "key-square",
          permission: "api-keys.view",
        },
        // 日志页必须是「认证与安全」的直接子项：侧边栏只渲染两级菜单，
        // 三级子项（旧 /admin/audit 分组下的登录/操作日志）不会显示。
        // 页面路径保持不变（/admin/audit/*），因此直达链接与面包屑均有效。
        {
          path: "/admin/audit/login-log",
          name: "nav.admin.loginLog",
          icon: "log-in",
          permission: "audit.view",
        },
        {
          path: "/admin/audit/operation-log",
          name: "nav.admin.operationLog",
          icon: "file-text",
          permission: "audit.view",
        },
      ],
    },
    // ③ 运营内容
    {
      path: "/admin/content",
      name: "nav.admin.groupOperations",
      icon: "megaphone",
      isGroup: true,
      routes: [
        {
          path: "/admin/content/banners",
          name: "nav.admin.contentBanners",
          icon: "image",
          permission: "content.manage",
        },
        {
          path: "/admin/content/announcements",
          name: "nav.admin.contentAnnouncements",
          icon: "megaphone",
          permission: "content.manage",
        },
        {
          path: "/admin/notifications",
          name: "nav.admin.notifications",
          icon: "bell",
          permission: "notifications.view",
        },
      ],
    },
    // ④ 系统
    {
      path: "/admin/system-group",
      name: "nav.admin.groupSystem",
      icon: "settings",
      isGroup: true,
      routes: [
        {
          path: "/admin/email",
          name: "nav.admin.email",
          icon: "mail",
          permission: "system.view",
        },
        {
          // 短信供应商配置（Phase 5）：签名/模板/密钥/测试发送
          path: "/admin/system/sms",
          name: "nav.admin.sms",
          icon: "message-square",
          permission: "system.edit",
        },
        {
          path: "/admin/system",
          name: "nav.admin.system",
          icon: "settings",
          permission: "system.view",
        },
        {
          path: "/admin/status",
          name: "nav.admin.status",
          icon: "activity",
          permission: "status.view",
        },
      ],
    },
  ],
};
