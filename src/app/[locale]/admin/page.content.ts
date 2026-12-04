import { t, type Dictionary } from "intlayer";

/**
 * 管理后台首页字典（admin-dashboard）。
 *
 * 覆盖 Dashboard 标题、统计卡片、最近注册用户表格列名与快捷操作入口。
 */
const adminDashboardContent = {
  key: "admin-dashboard",
  content: {
    title: t({ "zh-CN": "管理后台", "zh-HK": "管理後台", en: "Admin Dashboard" }),
    totalUsers: t({ "zh-CN": "用户总数", "zh-HK": "用戶總數", en: "Total Users" }),
    activeUsers: t({ "zh-CN": "活跃用户", "zh-HK": "活躍用戶", en: "Active Users" }),
    totalRoles: t({ "zh-CN": "角色数", "zh-HK": "角色數", en: "Roles" }),
    totalOrgs: t({ "zh-CN": "组织数", "zh-HK": "組織數", en: "Organizations" }),
    recentUsers: t({ "zh-CN": "最近注册用户", "zh-HK": "最近註冊用戶", en: "Recent Sign-ups" }),
    quickActions: t({ "zh-CN": "快捷操作", "zh-HK": "快捷操作", en: "Quick Actions" }),
    colUsername: t({ "zh-CN": "用户名", "zh-HK": "用戶名", en: "Username" }),
    colEmail: t({ "zh-CN": "邮箱", "zh-HK": "郵箱", en: "Email" }),
    colRegisteredAt: t({ "zh-CN": "注册时间", "zh-HK": "註冊時間", en: "Registered At" }),
    goUsers: t({ "zh-CN": "用户管理", "zh-HK": "用戶管理", en: "User Management" }),
    goRoles: t({ "zh-CN": "角色管理", "zh-HK": "角色管理", en: "Role Management" }),
    goOrgs: t({ "zh-CN": "组织管理", "zh-HK": "組織管理", en: "Organization" }),
    goLoginLogs: t({ "zh-CN": "登录日志", "zh-HK": "登入日誌", en: "Login Logs" }),
    goOperationLogs: t({ "zh-CN": "操作日志", "zh-HK": "操作日誌", en: "Operation Logs" }),
    goAppAccounts: t({ "zh-CN": "APP 用户", "zh-HK": "APP 用戶", en: "App Users" }),
    goAnnouncements: t({ "zh-CN": "公告管理", "zh-HK": "公告管理", en: "Announcements" }),
    loadFailed: t({
      "zh-CN": "统计数据加载失败，请重试",
      "zh-HK": "統計數據加載失敗，請重試",
      en: "Failed to load statistics. Please retry.",
    }),
  },
} satisfies Dictionary;

export default adminDashboardContent;
