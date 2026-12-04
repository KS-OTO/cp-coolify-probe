import { t, type Dictionary } from "intlayer";

/**
 * 个人主页（U01）字典：欢迎语、统计卡片、最近活动与快捷入口文案。
 *
 * 字典 key：`dashboard`（全局唯一，见 i18n 字典注册表）。
 * 消费方式：客户端组件通过 `useIntlayer("dashboard")` 读取字段。
 * 动态部分：`welcome` 为 `{name}` 占位模板，消费处
 * 用 `.replace("{name}", userName)` 注入当前用户名。
 *
 * U8 多角色审查：统计卡/最近活动真实化——mock 时代的
 * statsProjects/statsStatus/statsTasks 与假活动文案（activityViewReport 等）
 * 移除，替换为登录次数/活跃会话/未读通知与真实登录活动。
 */
const content = {
  key: "dashboard",
  content: t({
    "zh-CN": {
      welcome: "欢迎回来，{name}",
      subtitle: "这是您的工作台概览",
      defaultUserName: "用户",
      statsLogins: "登录次数",
      statsSessions: "活跃会话",
      statsNotifications: "未读通知",
      recentActivity: "最近活动",
      activitySuccess: "登录成功",
      activityFail: "登录失败",
      activityResult: "结果",
      activityTime: "时间",
      quickActions: "快捷入口",
      goSettings: "个人设置",
      goApiKeys: "API Keys",
      goSecurity: "安全设置",
      goAdmin: "管理后台",
      activityEmpty: "暂无活动",
      activityError: "活动加载失败",
      retry: "重试",
      recentAnnouncements: "最新公告",
      announcementEmpty: "暂无公告",
      announcementError: "公告加载失败",
      announcementViewAll: "查看全部公告",
      announcementPinned: "置顶",
    },
    "zh-HK": {
      welcome: "歡迎回來，{name}",
      subtitle: "這是您的工作台概覽",
      defaultUserName: "用戶",
      statsLogins: "登入次數",
      statsSessions: "活躍會話",
      statsNotifications: "未讀通知",
      recentActivity: "最近活動",
      activitySuccess: "登入成功",
      activityFail: "登入失敗",
      activityResult: "結果",
      activityTime: "時間",
      quickActions: "快捷入口",
      goSettings: "個人設定",
      goApiKeys: "API Keys",
      goSecurity: "安全設定",
      goAdmin: "管理後台",
      activityEmpty: "暫無活動",
      activityError: "活動載入失敗",
      retry: "重試",
      recentAnnouncements: "最新公告",
      announcementEmpty: "暫無公告",
      announcementError: "公告載入失敗",
      announcementViewAll: "查看全部公告",
      announcementPinned: "置頂",
    },
    en: {
      welcome: "Welcome back, {name}",
      subtitle: "Here's your workspace overview",
      defaultUserName: "User",
      statsLogins: "Logins",
      statsSessions: "Active Sessions",
      statsNotifications: "Unread Notifications",
      recentActivity: "Recent Activity",
      activitySuccess: "Signed in",
      activityFail: "Sign-in failed",
      activityResult: "Result",
      activityTime: "Time",
      quickActions: "Quick Actions",
      goSettings: "Settings",
      goApiKeys: "API Keys",
      goSecurity: "Security",
      goAdmin: "Admin Panel",
      activityEmpty: "No recent activity",
      activityError: "Failed to load activity",
      retry: "Retry",
      recentAnnouncements: "Latest Announcements",
      announcementEmpty: "No announcements",
      announcementError: "Failed to load announcements",
      announcementViewAll: "View all announcements",
      announcementPinned: "Pinned",
    },
  }),
} satisfies Dictionary;

export default content;
