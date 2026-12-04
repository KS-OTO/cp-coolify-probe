import { t, type Dictionary } from "intlayer";

/**
 * 管理后台系统运行状态页字典（admin-status）。
 *
 * 覆盖页面标题、刷新按钮、数据库 / 版本 / 缓存状态卡与错误文案。
 */
const adminStatusContent = {
  key: "admin-status",
  content: {
    title: t({
      "zh-CN": "运行状态",
      "zh-HK": "運行狀態",
      en: "System Status",
    }),
    description: t({
      "zh-CN": "系统运行状态、数据库连通性与缓存概览",
      "zh-HK": "系統運行狀態、數據庫連通性與緩存概覽",
      en: "Overview of system health, database connectivity and cache",
    }),
    refresh: t({
      "zh-CN": "刷新",
      "zh-HK": "重新整理",
      en: "Refresh",
    }),
    refreshing: t({
      "zh-CN": "探测中…",
      "zh-HK": "探測中…",
      en: "Checking…",
    }),
    overallStatus: t({
      "zh-CN": "整体状态",
      "zh-HK": "整體狀態",
      en: "Overall status",
    }),
    statusOk: t({
      "zh-CN": "正常",
      "zh-HK": "正常",
      en: "Healthy",
    }),
    statusDegraded: t({
      "zh-CN": "降级",
      "zh-HK": "降級",
      en: "Degraded",
    }),
    statusError: t({
      "zh-CN": "异常",
      "zh-HK": "異常",
      en: "Error",
    }),
    dbTitle: t({
      "zh-CN": "数据库",
      "zh-HK": "數據庫",
      en: "Database",
    }),
    dbConnected: t({
      "zh-CN": "连通",
      "zh-HK": "連通",
      en: "Connected",
    }),
    dbDisconnected: t({
      "zh-CN": "断开",
      "zh-HK": "斷開",
      en: "Disconnected",
    }),
    dbLatency: t({
      "zh-CN": "查询延迟",
      "zh-HK": "查詢延遲",
      en: "Query latency",
    }),
    versionTitle: t({
      "zh-CN": "版本信息",
      "zh-HK": "版本資訊",
      en: "Version",
    }),
    version: t({
      "zh-CN": "版本",
      "zh-HK": "版本",
      en: "Version",
    }),
    environment: t({
      "zh-CN": "运行环境",
      "zh-HK": "運行環境",
      en: "Environment",
    }),
    uptime: t({
      "zh-CN": "运行时长",
      "zh-HK": "運行時長",
      en: "Uptime",
    }),
    buildTime: t({
      "zh-CN": "构建时间",
      "zh-HK": "構建時間",
      en: "Build time",
    }),
    buildTimeUnknown: t({
      "zh-CN": "未知",
      "zh-HK": "未知",
      en: "Unknown",
    }),
    cacheTitle: t({
      "zh-CN": "缓存状态",
      "zh-HK": "緩存狀態",
      en: "Cache",
    }),
    sessionCache: t({
      "zh-CN": "会话缓存",
      "zh-HK": "會話緩存",
      en: "Session cache",
    }),
    oauthCache: t({
      "zh-CN": "OAuth 提供方缓存",
      "zh-HK": "OAuth 提供方緩存",
      en: "OAuth provider cache",
    }),
    cacheEnabled: t({
      "zh-CN": "已启用",
      "zh-HK": "已啟用",
      en: "Enabled",
    }),
    cacheDisabled: t({
      "zh-CN": "未启用",
      "zh-HK": "未啟用",
      en: "Disabled",
    }),
    cacheNone: t({
      "zh-CN": "无持久缓存",
      "zh-HK": "無持久緩存",
      en: "No persistent cache",
    }),
    msgLoadFailed: t({
      "zh-CN": "状态获取失败，请重试",
      "zh-HK": "狀態獲取失敗，請重試",
      en: "Failed to load status. Please retry.",
    }),
  },
} satisfies Dictionary;

export default adminStatusContent;
