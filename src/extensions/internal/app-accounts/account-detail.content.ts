/**
 * A13「APP 用户详情」三语字典（内部层 content）。
 *
 * 与 `account-detail-view.tsx` / `account-detail-sections.tsx` 的
 * `content.*` 一一对应；缺键会渲染为空串。
 */
import { t, type Dictionary } from "intlayer";

const appAccountDetailContent = {
  key: "admin-app-account-detail",
  content: {
    backToList: t({ "zh-CN": "返回 APP 用户", "zh-HK": "返回 APP 用戶", en: "Back to APP users" }),
    loading: t({ "zh-CN": "加载中…", "zh-HK": "載入中…", en: "Loading…" }),
    retry: t({ "zh-CN": "重试", "zh-HK": "重試", en: "Retry" }),
    errorTitle: t({ "zh-CN": "加载失败", "zh-HK": "載入失敗", en: "Failed to load" }),
    errorDesc: t({
      "zh-CN": "服务暂时不可用，可稍后重试。",
      "zh-HK": "服務暫時不可用，可稍後重試。",
      en: "The service is temporarily unavailable. Retry later.",
    }),
    forbiddenTitle: t({
      "zh-CN": "无权查看该账号",
      "zh-HK": "無權查看該帳號",
      en: "No access to this account",
    }),
    forbiddenDesc: t({
      "zh-CN": "需要 internal:app-accounts:detail 权限。",
      "zh-HK": "需要 internal:app-accounts:detail 權限。",
      en: "Requires the internal:app-accounts:detail permission.",
    }),
    notFoundTitle: t({
      "zh-CN": "账号不存在",
      "zh-HK": "帳號不存在",
      en: "Account not found",
    }),
    notFoundDesc: t({
      "zh-CN": "该账号可能已被删除，或链接已过期。",
      "zh-HK": "該帳號可能已被刪除，或連結已過期。",
      en: "The account may have been deleted, or the link is stale.",
    }),

    tabOverview: t({ "zh-CN": "概览", "zh-HK": "概覽", en: "Overview" }),
    tabPolicy: t({ "zh-CN": "防护配置", "zh-HK": "防護配置", en: "Policy" }),
    tabDevices: t({ "zh-CN": "设备成员", "zh-HK": "裝置成員", en: "Devices" }),
    tabActivity: t({ "zh-CN": "通知与反馈", "zh-HK": "通知與反饋", en: "Notifications" }),
    tabLegacy: t({ "zh-CN": "v1 遗留", "zh-HK": "v1 遺留", en: "v1 legacy" }),

    copy: t({ "zh-CN": "复制", "zh-HK": "複製", en: "Copy" }),
    toastCopied: t({ "zh-CN": "已复制", "zh-HK": "已複製", en: "Copied" }),
    unnamed: t({ "zh-CN": "未命名", "zh-HK": "未命名", en: "Unnamed" }),

    fAccountId: t({ "zh-CN": "账号 ID", "zh-HK": "帳號 ID", en: "Account ID" }),
    fDisplayName: t({ "zh-CN": "展示名", "zh-HK": "展示名", en: "Display name" }),
    fEmail: t({ "zh-CN": "邮箱（脱敏）", "zh-HK": "電郵（脫敏）", en: "Email (masked)" }),
    fIdp: t({ "zh-CN": "身份源 issuer", "zh-HK": "身份源 issuer", en: "IdP issuer" }),
    fLocale: t({ "zh-CN": "语言偏好", "zh-HK": "語言偏好", en: "Locale" }),
    fTimezone: t({ "zh-CN": "时区偏好", "zh-HK": "時區偏好", en: "Timezone" }),
    fLastAuth: t({ "zh-CN": "最后认证", "zh-HK": "最後認證", en: "Last sign-in" }),
    fCreatedAt: t({ "zh-CN": "建档时间", "zh-HK": "建檔時間", en: "Created" }),
    fUpdatedAt: t({ "zh-CN": "最近更新", "zh-HK": "最近更新", en: "Updated" }),
    fLegacyUser: t({ "zh-CN": "v1 遗留身份", "zh-HK": "v1 遺留身份", en: "v1 legacy identity" }),
    noStaffLink: t({
      "zh-CN": "无关联（v2 独立身份）",
      "zh-HK": "無關聯（v2 獨立身份）",
      en: "Not linked (standalone v2 identity)",
    }),
    fSubSuffix: t({ "zh-CN": "sub 末 6 位", "zh-HK": "sub 末 6 位", en: "sub suffix (6)" }),
    subSuffixHint: t({ "zh-CN": "sub 末 6 位", "zh-HK": "sub 末 6 位", en: "sub suffix" }),
    neverAuthed: t({ "zh-CN": "从未认证", "zh-HK": "從未認證", en: "Never" }),

    mDevices: t({ "zh-CN": "设备", "zh-HK": "裝置", en: "Devices" }),
    mDevicesHint: t({
      "zh-CN": "活跃 / 未移除总数",
      "zh-HK": "活躍 / 未移除總數",
      en: "active / all",
    }),
    mConsent: t({ "zh-CN": "统计同意", "zh-HK": "統計同意", en: "Consent" }),
    mConsentHint: t({ "zh-CN": "授权 · 撤回", "zh-HK": "授權 · 撤回", en: "granted · revoked" }),
    mPolicy: t({ "zh-CN": "防护配置", "zh-HK": "防護配置", en: "Policy" }),
    mActivity: t({ "zh-CN": "未读 / 待办", "zh-HK": "未讀 / 待辦", en: "Unread / open" }),
    mActivityHint: t({
      "zh-CN": "通知 · 反馈",
      "zh-HK": "通知 · 反饋",
      en: "notifications · feedback",
    }),
    mDiagnostics: t({ "zh-CN": "诊断包", "zh-HK": "診斷包", en: "Diagnostics" }),

    policySectionTitle: t({ "zh-CN": "防护配置", "zh-HK": "防護配置", en: "Protection policy" }),
    policyActive: t({ "zh-CN": "启用中", "zh-HK": "啟用中", en: "Active" }),
    policyArchived: t({ "zh-CN": "已停用", "zh-HK": "已停用", en: "Archived" }),
    policyNone: t({ "zh-CN": "无配置", "zh-HK": "無配置", en: "No policy" }),
    policyNoneHint: t({
      "zh-CN": "该账号尚未创建防护配置；APP 端首次配置后出现。",
      "zh-HK": "該帳號尚未建立防護配置；APP 端首次配置後出現。",
      en: "This account has no protection policy yet — it appears after the APP creates one.",
    }),
    goDevices: t({ "zh-CN": "查看设备", "zh-HK": "查看裝置", en: "View devices" }),
    openPolicy: t({ "zh-CN": "打开策略详情", "zh-HK": "打開策略詳情", en: "Open policy" }),
    fPolicyRevision: t({ "zh-CN": "策略版本", "zh-HK": "策略版本", en: "policyRevision" }),
    fEntriesRevision: t({ "zh-CN": "条目版本", "zh-HK": "條目版本", en: "entriesRevision" }),
    fNetworkRevision: t({
      "zh-CN": "网络策略版本",
      "zh-HK": "網絡策略版本",
      en: "networkRevision",
    }),
    fMergeSpec: t({ "zh-CN": "合并规范", "zh-HK": "合併規範", en: "mergeSpecVersion" }),

    devicesEmpty: t({
      "zh-CN": "该账号下没有设备。",
      "zh-HK": "該帳號下沒有裝置。",
      en: "This account has no devices.",
    }),
    dColName: t({ "zh-CN": "设备", "zh-HK": "裝置", en: "Device" }),
    filterQ: t({ "zh-CN": "设备名关键词", "zh-HK": "裝置名關鍵詞", en: "Device name" }),
    filterDeviceId: t({ "zh-CN": "设备 ID", "zh-HK": "裝置 ID", en: "Device ID" }),
    filterPlatform: t({ "zh-CN": "平台", "zh-HK": "平台", en: "Platform" }),
    filterStatus: t({ "zh-CN": "状态筛选", "zh-HK": "狀態篩選", en: "Filter status" }),
    filterRole: t({ "zh-CN": "角色筛选", "zh-HK": "角色篩選", en: "Filter role" }),
    filterApply: t({ "zh-CN": "筛选", "zh-HK": "篩選", en: "Filter" }),
    filterReset: t({ "zh-CN": "重置", "zh-HK": "重設", en: "Reset" }),
    statusAll: t({ "zh-CN": "全部状态", "zh-HK": "全部狀態", en: "All statuses" }),
    roleAll: t({ "zh-CN": "全部角色", "zh-HK": "全部角色", en: "All roles" }),
    devicesError: t({
      "zh-CN": "设备列表加载失败。",
      "zh-HK": "裝置列表載入失敗。",
      en: "Failed to load devices.",
    }),
    dColRole: t({ "zh-CN": "角色", "zh-HK": "角色", en: "Role" }),
    dColStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),
    dColApp: t({ "zh-CN": "平台 / 版本", "zh-HK": "平台 / 版本", en: "Platform" }),
    dColLastSeen: t({ "zh-CN": "最近活跃", "zh-HK": "最近活躍", en: "Last seen" }),
    dColJoined: t({ "zh-CN": "入组方式", "zh-HK": "入組方式", en: "Joined via" }),
    dColActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    roleMaster: t({ "zh-CN": "主控", "zh-HK": "主控", en: "Master" }),
    roleMember: t({ "zh-CN": "成员", "zh-HK": "成員", en: "Member" }),
    statusActive: t({ "zh-CN": "正常", "zh-HK": "正常", en: "Active" }),
    statusSuspended: t({ "zh-CN": "已暂停", "zh-HK": "已暫停", en: "Suspended" }),
    statusRemoved: t({ "zh-CN": "已移除", "zh-HK": "已移除", en: "Removed" }),
    neverSeen: t({ "zh-CN": "从未上报", "zh-HK": "從未上報", en: "Never" }),
    offline: t({ "zh-CN": "离线", "zh-HK": "離線", en: "Offline" }),
    daysUnit: t({ "zh-CN": " 天", "zh-HK": " 天", en: "d" }),
    copyDeviceId: t({ "zh-CN": "复制设备 ID", "zh-HK": "複製裝置 ID", en: "Copy device ID" }),
    viaClaim: t({ "zh-CN": "登录认领", "zh-HK": "登入認領", en: "Claim" }),
    viaInvite: t({ "zh-CN": "邀请码", "zh-HK": "邀請碼", en: "Invite" }),
    viaRegister: t({ "zh-CN": "匿名登记", "zh-HK": "匿名登記", en: "Register" }),
    actionUnbind: t({ "zh-CN": "解绑", "zh-HK": "解綁", en: "Unbind" }),
    actionForceLogout: t({ "zh-CN": "强制下线", "zh-HK": "強制下線", en: "Force sign-out" }),
    unbindMasterHint: t({
      "zh-CN": "主控设备不可解绑；如需更换请由用户在 APP 端操作。",
      "zh-HK": "主控裝置不可解綁；如需更換請由用戶在 APP 端操作。",
      en: "Master devices cannot be unbound; the user must switch it in the APP.",
    }),
    loadMore: t({ "zh-CN": "加载更多", "zh-HK": "載入更多", en: "Load more" }),

    notificationsTitle: t({ "zh-CN": "最近通知", "zh-HK": "最近通知", en: "Recent notifications" }),
    notificationsEmpty: t({
      "zh-CN": "暂无通知。",
      "zh-HK": "暫無通知。",
      en: "No notifications.",
    }),
    feedbackTitle: t({ "zh-CN": "最近反馈", "zh-HK": "最近反饋", en: "Recent feedback" }),
    feedbackEmpty: t({ "zh-CN": "暂无反馈。", "zh-HK": "暫無反饋。", en: "No feedback." }),
    consentsTitle: t({ "zh-CN": "统计同意", "zh-HK": "統計同意", en: "Stats consent" }),
    consentsEmpty: t({
      "zh-CN": "所有设备均未表态（默认不上传统计）。",
      "zh-HK": "所有裝置均未表態（預設不上傳統計）。",
      en: "No device has declared consent — nothing is uploaded by default.",
    }),
    read: t({ "zh-CN": "已读", "zh-HK": "已讀", en: "Read" }),
    unread: t({ "zh-CN": "未读", "zh-HK": "未讀", en: "Unread" }),
    cColDevice: t({ "zh-CN": "设备", "zh-HK": "裝置", en: "Device" }),
    cColState: t({ "zh-CN": "同意态", "zh-HK": "同意態", en: "State" }),
    cColEpoch: t({ "zh-CN": "代次", "zh-HK": "代次", en: "Epoch" }),
    cColUpdated: t({ "zh-CN": "最近变更", "zh-HK": "最近變更", en: "Updated" }),
    cColConsentedAt: t({ "zh-CN": "授权时间", "zh-HK": "授權時間", en: "Granted at" }),
    cColRevokedAt: t({ "zh-CN": "撤回时间", "zh-HK": "撤回時間", en: "Revoked at" }),
    consentGranted: t({ "zh-CN": "已授权", "zh-HK": "已授權", en: "Granted" }),
    consentRevoked: t({ "zh-CN": "已撤回", "zh-HK": "已撤回", en: "Revoked" }),

    legacyNone: t({
      "zh-CN": "无（纯 v2 账号）",
      "zh-HK": "無（純 v2 帳號）",
      en: "None (pure v2 account)",
    }),
    legacyHint: t({
      "zh-CN":
        "v1 遗留身份是 staff 侧的 user_id；仅有历史数据迁移的账号才会命中。后台不提供跨域写操作。",
      "zh-HK":
        "v1 遺留身份是 staff 側的 user_id；僅有歷史數據遷移的帳號才會命中。後台不提供跨域寫操作。",
      en: "The v1 identity is a staff-side user_id; only accounts migrated from history match it. No cross-domain writes are offered here.",
    }),
    legacyFilesTitle: t({
      "zh-CN": "v1 规则文件",
      "zh-HK": "v1 規則檔案",
      en: "v1 rule files",
    }),
    legacyFilesEmpty: t({
      "zh-CN": "v1 客户端未上报任何规则文件。",
      "zh-HK": "v1 客戶端未上報任何規則檔案。",
      en: "The v1 client has not uploaded any rule files.",
    }),
    legacyFilesNoBridge: t({
      "zh-CN": "未桥接 v1 遗留身份，无规则文件可列。",
      "zh-HK": "未橋接 v1 遺留身份，無規則檔案可列。",
      en: "No v1 legacy identity is bridged, so there are no rule files to list.",
    }),
    rfColName: t({ "zh-CN": "文件名", "zh-HK": "檔案名", en: "File" }),
    rfColSize: t({ "zh-CN": "大小", "zh-HK": "大小", en: "Size" }),
    rfColLines: t({ "zh-CN": "条数", "zh-HK": "條數", en: "Lines" }),
    rfColUpdated: t({ "zh-CN": "更新时间", "zh-HK": "更新時間", en: "Updated" }),
    rfColStatus: t({ "zh-CN": "状态", "zh-HK": "狀態", en: "Status" }),

    quotaTitle: t({ "zh-CN": "额度与清理", "zh-HK": "額度與清理", en: "Quota & purge" }),
    quotaHint: t({
      "zh-CN": "删除聚合统计等写面默认关闭；如需启用请先完成内部统计存储落地。",
      "zh-HK": "刪除聚合統計等寫面預設關閉；如需啟用請先完成內部統計存儲落地。",
      en: "Destructive stats operations are disabled by default until internal stats storage lands.",
    }),
    quotaAction: t({
      "zh-CN": "删除聚合（未启用）",
      "zh-HK": "刪除聚合（未啟用）",
      en: "Purge aggregates (disabled)",
    }),

    errConfirmMismatch: t({
      "zh-CN": "设备名不一致，请重新输入。",
      "zh-HK": "裝置名不一致，請重新輸入。",
      en: "Device name does not match. Please retype it.",
    }),
    unbindTitle: t({ "zh-CN": "解绑设备", "zh-HK": "解綁裝置", en: "Unbind device" }),
    unbindDesc: t({
      "zh-CN": "解绑后该设备退出租约并释放槽位，用户需重新登录认领。目标设备：",
      "zh-HK": "解綁後該裝置退出租約並釋放槽位，用戶需重新登入認領。目標裝置：",
      en: "The device leaves the account and frees its slot; the user must sign in again. Target:",
    }),
    confirmNameLabel: t({
      "zh-CN": "输入设备名以确认",
      "zh-HK": "輸入裝置名以確認",
      en: "Type the device name to confirm",
    }),
    reasonLabel: t({
      "zh-CN": "处置原因（可选）",
      "zh-HK": "處置原因（可選）",
      en: "Reason (optional)",
    }),
    reasonPlaceholder: t({
      "zh-CN": "写入审计，≤200 字",
      "zh-HK": "寫入審計，≤200 字",
      en: "Recorded in the audit log, ≤200 chars",
    }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    confirm: t({ "zh-CN": "确认", "zh-HK": "確認", en: "Confirm" }),
    busy: t({ "zh-CN": "处理中…", "zh-HK": "處理中…", en: "Working…" }),
    forceLogoutTitle: t({
      "zh-CN": "强制下线设备",
      "zh-HK": "強制下線裝置",
      en: "Force sign-out",
    }),
    forceLogoutDesc: t({
      "zh-CN": "将吊销该设备全部会话并要求重新登录；设备仍保留在账号下。目标设备：",
      "zh-HK": "將吊銷該裝置全部會話並要求重新登入；裝置仍保留在帳號下。目標裝置：",
      en: "Revokes all sessions on this device and requires a new sign-in. The device stays in the account. Target:",
    }),
    noticeUnbound: t({
      "zh-CN": "设备已解绑，槽位已释放",
      "zh-HK": "裝置已解綁，槽位已釋放",
      en: "Device unbound and its slot released",
    }),
    noticeForced: t({
      "zh-CN": "已吊销该设备的全部会话",
      "zh-HK": "已吊銷該裝置的全部會話",
      en: "All sessions on the device were revoked",
    }),
    noticeForceFailed: t({
      "zh-CN": "强制下线失败，请稍后重试",
      "zh-HK": "強制下線失敗，請稍後重試",
      en: "Force sign-out failed, please retry",
    }),
    dismiss: t({ "zh-CN": "关闭提示", "zh-HK": "關閉提示", en: "Dismiss" }),
  },
} satisfies Dictionary;

export default appAccountDetailContent;
