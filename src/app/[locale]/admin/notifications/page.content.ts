import { t, type Dictionary } from "intlayer";

/**
 * 消息通知管理页字典（admin-notifications）。
 *
 * 覆盖页面标题、Tab 筛选、列表列名、类型/状态标签与操作消息文案。
 */
const adminNotificationsContent = {
  key: "admin-notifications",
  content: {
    title: t({ "zh-CN": "消息通知", "zh-HK": "消息通知", en: "Notifications" }),
    tabAll: t({ "zh-CN": "全部", "zh-HK": "全部", en: "All" }),
    tabUnread: t({ "zh-CN": "未读", "zh-HK": "未讀", en: "Unread" }),
    tabRead: t({ "zh-CN": "已读", "zh-HK": "已讀", en: "Read" }),
    colTitle: t({ "zh-CN": "标题", "zh-HK": "標題", en: "Title" }),
    colContent: t({ "zh-CN": "内容", "zh-HK": "內容", en: "Content" }),
    colType: t({ "zh-CN": "类型", "zh-HK": "類型", en: "Type" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    colTime: t({ "zh-CN": "时间", "zh-HK": "時間", en: "Time" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    typeSystem: t({ "zh-CN": "系统", "zh-HK": "系統", en: "System" }),
    typeSecurity: t({ "zh-CN": "安全", "zh-HK": "安全", en: "Security" }),
    typeTodo: t({ "zh-CN": "待办", "zh-HK": "待辦", en: "To-do" }),
    statusUnread: t({ "zh-CN": "未读", "zh-HK": "未讀", en: "Unread" }),
    statusRead: t({ "zh-CN": "已读", "zh-HK": "已讀", en: "Read" }),
    actionMarkRead: t({ "zh-CN": "标为已读", "zh-HK": "標為已讀", en: "Mark as read" }),
    markAllRead: t({ "zh-CN": "全部已读", "zh-HK": "全部已讀", en: "Mark all as read" }),
    msgMarkedRead: t({ "zh-CN": "已标记为已读", "zh-HK": "已標記為已讀", en: "Marked as read" }),
    msgMarkedAllRead: t({
      "zh-CN": "已全部标记为已读",
      "zh-HK": "已全部標記為已讀",
      en: "All notifications marked as read",
    }),
    msgLoadFailed: t({
      "zh-CN": "通知加载失败",
      "zh-HK": "通知載入失敗",
      en: "Failed to load notifications",
    }),
    msgMarkFailed: t({
      "zh-CN": "操作失败，请稍后重试",
      "zh-HK": "操作失敗，請稍後重試",
      en: "Action failed, please try again",
    }),
    sendNotification: t({
      "zh-CN": "发送通知",
      "zh-HK": "發送通知",
      en: "Send notification",
    }),
    sendDescription: t({
      "zh-CN": "向全体用户、指定角色或指定用户发送站内通知",
      "zh-HK": "向全體用戶、指定角色或指定用戶發送站內通知",
      en: "Send an in-app notification to all users, a role, or a single user",
    }),
    sendTitle: t({ "zh-CN": "标题", "zh-HK": "標題", en: "Title" }),
    sendBody: t({ "zh-CN": "正文", "zh-HK": "正文", en: "Message" }),
    sendAudience: t({ "zh-CN": "受众", "zh-HK": "受眾", en: "Audience" }),
    audienceAll: t({ "zh-CN": "全体用户", "zh-HK": "全體用戶", en: "All users" }),
    audienceRole: t({ "zh-CN": "指定角色", "zh-HK": "指定角色", en: "A role" }),
    audienceUser: t({ "zh-CN": "指定用户", "zh-HK": "指定用戶", en: "A user" }),
    sendRole: t({ "zh-CN": "角色", "zh-HK": "角色", en: "Role" }),
    sendUser: t({ "zh-CN": "用户", "zh-HK": "用戶", en: "User" }),
    sendUserPlaceholder: t({
      "zh-CN": "搜索姓名或邮箱",
      "zh-HK": "搜尋姓名或電郵",
      en: "Search by name or email",
    }),
    sendUserEmpty: t({
      "zh-CN": "未找到匹配用户",
      "zh-HK": "未找到匹配用戶",
      en: "No matching user",
    }),
    sendLevel: t({ "zh-CN": "级别", "zh-HK": "級別", en: "Level" }),
    levelInfo: t({ "zh-CN": "普通", "zh-HK": "普通", en: "Info" }),
    levelWarning: t({ "zh-CN": "提醒", "zh-HK": "提醒", en: "Warning" }),
    levelCritical: t({ "zh-CN": "重要", "zh-HK": "重要", en: "Critical" }),
    sendCancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    sendSubmit: t({ "zh-CN": "发送", "zh-HK": "發送", en: "Send" }),
    sendSubmitting: t({ "zh-CN": "发送中…", "zh-HK": "發送中…", en: "Sending…" }),
    msgSendSuccess: t({
      "zh-CN": "已发送给 {count} 位用户",
      "zh-HK": "已發送給 {count} 位用戶",
      en: "Sent to {count} users",
    }),
    msgSendFailed: t({
      "zh-CN": "发送失败，请稍后重试",
      "zh-HK": "發送失敗，請稍後重試",
      en: "Failed to send, please try again",
    }),
  },
} satisfies Dictionary;

export default adminNotificationsContent;
