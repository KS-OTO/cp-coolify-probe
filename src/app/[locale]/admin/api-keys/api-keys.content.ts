import { t, type Dictionary } from "intlayer";

/**
 * Admin API Key 管理页字典（admin-api-keys）。
 *
 * 覆盖列表列名、搜索、吊销确认对话框与消息文案。
 */
const adminApiKeysContent = {
  key: "admin-api-keys",
  content: {
    title: t({
      "zh-CN": "API Key 管理",
      "zh-HK": "API Key 管理",
      en: "API Keys",
    }),
    searchPlaceholder: t({
      "zh-CN": "搜索名称 / 前缀 / 用户 / 组织 / 创建人",
      "zh-HK": "搜尋名稱 / 前綴 / 用戶 / 組織 / 創建人",
      en: "Search name / prefix / user / organization / creator",
    }),
    searchAria: t({ "zh-CN": "搜索", "zh-HK": "搜尋", en: "Search" }),
    colOwnerType: t({ "zh-CN": "归属", "zh-HK": "歸屬", en: "Ownership" }),
    colOwner: t({ "zh-CN": "用户 / 组织", "zh-HK": "用戶 / 組織", en: "User / Organization" }),
    ownerUser: t({ "zh-CN": "用户", "zh-HK": "用戶", en: "User" }),
    ownerOrganization: t({ "zh-CN": "组织", "zh-HK": "組織", en: "Organization" }),
    ownerUnknown: t({ "zh-CN": "未知用户", "zh-HK": "未知用戶", en: "Unknown user" }),
    creatorLabel: t({ "zh-CN": "创建人", "zh-HK": "創建人", en: "Created by" }),
    creatorUnknown: t({ "zh-CN": "创建人未知", "zh-HK": "創建人未知", en: "Creator unknown" }),
    colName: t({ "zh-CN": "名称", "zh-HK": "名稱", en: "Name" }),
    colPrefix: t({ "zh-CN": "前缀", "zh-HK": "前綴", en: "Prefix" }),
    colStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    colExpires: t({ "zh-CN": "过期时间", "zh-HK": "過期時間", en: "Expires At" }),
    colCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "創建時間", en: "Created At" }),
    colCreatedVia: t({ "zh-CN": "创建方式", "zh-HK": "創建方式", en: "Created Via" }),
    createdViaManual: t({ "zh-CN": "手动创建", "zh-HK": "手動創建", en: "Manual" }),
    createdViaApi: t({ "zh-CN": "API 创建", "zh-HK": "API 創建", en: "Via API" }),
    colLastUsed: t({ "zh-CN": "最近使用", "zh-HK": "最近使用", en: "Last Used" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    statusActive: t({ "zh-CN": "启用", "zh-HK": "啟用", en: "Active" }),
    statusRevoked: t({ "zh-CN": "已吊销", "zh-HK": "已撤銷", en: "Revoked" }),
    statusExpired: t({ "zh-CN": "已过期", "zh-HK": "已過期", en: "Expired" }),
    neverExpires: t({ "zh-CN": "永不过期", "zh-HK": "永不過期", en: "Never expires" }),
    neverUsed: t({ "zh-CN": "从未使用", "zh-HK": "從未使用", en: "Never used" }),
    actionRevoke: t({ "zh-CN": "吊销", "zh-HK": "撤銷", en: "Revoke" }),
    actionDelete: t({ "zh-CN": "删除", "zh-HK": "刪除", en: "Delete" }),
    actionRenew: t({ "zh-CN": "续期", "zh-HK": "續期", en: "Renew" }),
    confirmRevokeTitle: t({
      "zh-CN": "确认吊销此 API Key？",
      "zh-HK": "確認撤銷此 API Key？",
      en: "Revoke this API key?",
    }),
    confirmRevokeDesc: t({
      "zh-CN": "吊销后该 Key 将立即失效，且无法恢复。",
      "zh-HK": "撤銷後該 Key 將即時失效，且無法復原。",
      en: "The key will be revoked immediately and cannot be restored.",
    }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    revoking: t({ "zh-CN": "吊销中...", "zh-HK": "撤銷中...", en: "Revoking..." }),
    msgRevoked: t({ "zh-CN": "已吊销", "zh-HK": "已撤銷", en: "Revoked" }),
    msgRevokeFailed: t({ "zh-CN": "吊销失败", "zh-HK": "撤銷失敗", en: "Revoke failed" }),
    confirmDeleteTitle: t({
      "zh-CN": "确认删除此 API Key？",
      "zh-HK": "確認刪除此 API Key？",
      en: "Delete this API key?",
    }),
    confirmDeleteDesc: t({
      "zh-CN": "删除后该记录将从数据库移除，只保留审计日志，无法恢复。仅已吊销的 Key 可删除。",
      "zh-HK": "刪除後該記錄將從資料庫移除，只保留審計日誌，無法復原。僅已撤銷的 Key 可刪除。",
      en: "The record is removed from the database (audit log is kept) and cannot be restored. Only revoked keys can be deleted.",
    }),
    deleting: t({ "zh-CN": "删除中...", "zh-HK": "刪除中...", en: "Deleting..." }),
    msgDeleted: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    msgDeleteFailed: t({ "zh-CN": "删除失败", "zh-HK": "刪除失敗", en: "Delete failed" }),
    confirmRenewTitle: t({
      "zh-CN": "确认为此 API Key 续期？",
      "zh-HK": "確認此 API Key 續期？",
      en: "Renew this API key?",
    }),
    confirmRenewDesc: t({
      "zh-CN": "过期时间将重置为一年后（自当前时间起算）。",
      "zh-HK": "過期時間將重置為一年後（自目前時間起算）。",
      en: "The expiry is reset to one year from now.",
    }),
    renewing: t({ "zh-CN": "续期中...", "zh-HK": "續期中...", en: "Renewing..." }),
    msgRenewed: t({ "zh-CN": "已续期", "zh-HK": "已續期", en: "Renewed" }),
    msgRenewFailed: t({ "zh-CN": "续期失败", "zh-HK": "續期失敗", en: "Renew failed" }),
    msgLoadFailed: t({ "zh-CN": "查询失败", "zh-HK": "查詢失敗", en: "Failed to load" }),
  },
} satisfies Dictionary;

export default adminApiKeysContent;
