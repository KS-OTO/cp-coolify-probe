/**
 * A14「防护配置详情」三语字典（内部层 content）。
 *
 * 键与 `policy-detail-view.tsx` / `policy-detail-sections.tsx` 的
 * `content.*` 一一对应；占位符 `{active}`/`{deleted}`/`{blacklist}`/
 * `{whitelist}`/`{source}`/`{rest}` 由视图侧替换。
 */
import { t, type Dictionary } from "intlayer";

const policyDetailContent = {
  key: "admin-policy-detail",
  content: {
    backToAccount: t({
      "zh-CN": "返回所属用户",
      "zh-HK": "返回所屬用戶",
      en: "Back to account",
    }),
    loading: t({ "zh-CN": "加载中…", "zh-HK": "載入中…", en: "Loading…" }),
    retry: t({ "zh-CN": "重试", "zh-HK": "重試", en: "Retry" }),
    errorTitle: t({ "zh-CN": "加载失败", "zh-HK": "載入失敗", en: "Failed to load" }),
    errorDesc: t({
      "zh-CN": "服务暂时不可用，可稍后重试。",
      "zh-HK": "服務暫時不可用，可稍後重試。",
      en: "The service is temporarily unavailable. Retry later.",
    }),
    forbiddenTitle: t({
      "zh-CN": "无权访问防护配置",
      "zh-HK": "無權存取防護配置",
      en: "No access to protection policies",
    }),
    forbiddenDesc: t({
      "zh-CN": "当前角色缺少 internal:policies:view 权限，请联系管理员。",
      "zh-HK": "目前角色缺少 internal:policies:view 權限，請聯絡管理員。",
      en: "Your role lacks the internal:policies:view permission. Contact an administrator.",
    }),
    notFoundTitle: t({
      "zh-CN": "防护配置不存在",
      "zh-HK": "防護配置不存在",
      en: "Policy not found",
    }),
    notFoundDesc: t({
      "zh-CN": "该策略集可能已被删除，或链接已过期。",
      "zh-HK": "該策略集可能已被刪除，或連結已過期。",
      en: "The policy may have been removed, or the link is stale.",
    }),
    copyPolicyId: t({ "zh-CN": "复制策略集 ID", "zh-HK": "複製策略集 ID", en: "Copy policy ID" }),
    copyPolicyIdDone: t({
      "zh-CN": "已复制策略集 ID",
      "zh-HK": "已複製策略集 ID",
      en: "Policy ID copied",
    }),
    copyPolicyIdFailed: t({
      "zh-CN": "复制失败，请手动选中 ID 复制。",
      "zh-HK": "複製失敗，請手動選取 ID 複製。",
      en: "Copy failed — select the ID and copy it manually.",
    }),
    archivedNotice: t({
      "zh-CN": "该策略集已停用（只读）：设备不再应用它，条目与网络策略保留。",
      "zh-HK": "該策略集已停用（唯讀）：裝置不再套用它，條目與網絡策略保留。",
      en: "This policy is archived (read-only): devices no longer apply it; entries and network policy are kept.",
    }),

    statusActive: t({ "zh-CN": "生效中", "zh-HK": "生效中", en: "Active" }),
    statusArchived: t({ "zh-CN": "已停用", "zh-HK": "已停用", en: "Archived" }),
    accountLabel: t({ "zh-CN": "所属账号", "zh-HK": "所屬帳號", en: "Account" }),
    fPolicyRevision: t({ "zh-CN": "策略版本", "zh-HK": "策略版本", en: "Policy revision" }),
    fEntriesRevision: t({ "zh-CN": "条目版本", "zh-HK": "條目版本", en: "Entries revision" }),
    fNetworkRevision: t({ "zh-CN": "网络版本", "zh-HK": "網絡版本", en: "Network revision" }),
    fMergeSpec: t({ "zh-CN": "合并规范", "zh-HK": "合併規範", en: "Merge spec" }),
    fCreatedAt: t({ "zh-CN": "创建时间", "zh-HK": "建立時間", en: "Created" }),
    fUpdatedAt: t({ "zh-CN": "更新时间", "zh-HK": "更新時間", en: "Updated" }),
    revisionHint: t({
      "zh-CN":
        "三个版本号独立递增：改条目只动条目版本，改网络策略只动网络版本，改归属/元信息才动策略版本。",
      "zh-HK":
        "三個版本號獨立遞增：改條目只動條目版本，改網絡策略只動網絡版本，改歸屬／元資料才動策略版本。",
      en: "The three revisions advance independently: editing entries bumps only entries, network changes bump only network, and ownership/metadata changes bump policy.",
    }),

    entriesTitle: t({ "zh-CN": "规则条目", "zh-HK": "規則條目", en: "Rule entries" }),
    entriesCounts: t({
      "zh-CN":
        "生效 {active} · 墓碑 {deleted} · 黑名单 {blacklist} · 白名单 {whitelist} · 来自源 {source}",
      "zh-HK":
        "生效 {active} · 墓碑 {deleted} · 黑名單 {blacklist} · 白名單 {whitelist} · 來自源 {source}",
      en: "Active {active} · Tombstoned {deleted} · Blacklist {blacklist} · Whitelist {whitelist} · From source {source}",
    }),
    entriesEmpty: t({
      "zh-CN": "暂无条目。条目由 APP 端主控设备管理，后台仅查看。",
      "zh-HK": "暫無條目。條目由 APP 端主控裝置管理，後台僅檢視。",
      en: "No entries. Entries are managed by the master device in the app; this console is read-only.",
    }),
    eColKind: t({ "zh-CN": "类型", "zh-HK": "類型", en: "Kind" }),
    eColPattern: t({ "zh-CN": "匹配内容", "zh-HK": "匹配內容", en: "Pattern" }),
    eColType: t({ "zh-CN": "匹配方式", "zh-HK": "匹配方式", en: "Match type" }),
    eColOrigin: t({ "zh-CN": "来源", "zh-HK": "來源", en: "Origin" }),
    eColCategory: t({ "zh-CN": "分类", "zh-HK": "分類", en: "Category" }),
    eColEnabled: t({ "zh-CN": "启用", "zh-HK": "啟用", en: "Enabled" }),
    eColUpdated: t({ "zh-CN": "更新时间", "zh-HK": "更新時間", en: "Updated" }),
    kindBlacklist: t({ "zh-CN": "黑名单", "zh-HK": "黑名單", en: "Blacklist" }),
    kindWhitelist: t({ "zh-CN": "白名单", "zh-HK": "白名單", en: "Whitelist" }),
    entryTypeDomain: t({ "zh-CN": "域名", "zh-HK": "域名", en: "Domain" }),
    entryTypeWildcard: t({ "zh-CN": "通配符", "zh-HK": "通配符", en: "Wildcard" }),
    entryTypeRegex: t({ "zh-CN": "正则", "zh-HK": "正則", en: "Regex" }),
    entryTypeAdblock: t({ "zh-CN": "Adblock 语法", "zh-HK": "Adblock 語法", en: "Adblock" }),
    rawLabel: t({ "zh-CN": "原始输入", "zh-HK": "原始輸入", en: "Raw input" }),
    tombstoned: t({ "zh-CN": "已删除", "zh-HK": "已刪除", en: "Deleted" }),
    originSource: t({ "zh-CN": "规则源", "zh-HK": "規則源", en: "Source" }),
    originUser: t({ "zh-CN": "用户录入", "zh-HK": "用戶錄入", en: "User" }),
    enabled: t({ "zh-CN": "已启用", "zh-HK": "已啟用", en: "Enabled" }),
    disabled: t({ "zh-CN": "已停用", "zh-HK": "Disabled", en: "Disabled" }),
    loadMore: t({ "zh-CN": "加载更多", "zh-HK": "載入更多", en: "Load more" }),
    filterKind: t({ "zh-CN": "类型筛选", "zh-HK": "類型篩選", en: "Kind filter" }),
    filterAll: t({ "zh-CN": "全部", "zh-HK": "全部", en: "All" }),
    filterQ: t({ "zh-CN": "关键词", "zh-HK": "關鍵詞", en: "Keyword" }),
    filterQPlaceholder: t({
      "zh-CN": "搜索域名、URL 或原始输入",
      "zh-HK": "搜尋域名、URL 或原始輸入",
      en: "Search domain, URL or raw input",
    }),
    filterQAction: t({ "zh-CN": "搜索", "zh-HK": "搜尋", en: "Search" }),
    filterEntryType: t({
      "zh-CN": "匹配方式筛选",
      "zh-HK": "匹配方式篩選",
      en: "Match type filter",
    }),
    filterOrigin: t({ "zh-CN": "来源筛选", "zh-HK": "來源篩選", en: "Origin filter" }),
    filterEnabled: t({ "zh-CN": "启停筛选", "zh-HK": "啟停篩選", en: "Enabled filter" }),
    includeDeleted: t({
      "zh-CN": "含已删除条目",
      "zh-HK": "含已刪除條目",
      en: "Include deleted",
    }),

    networkTitle: t({ "zh-CN": "网络策略", "zh-HK": "網絡策略", en: "Network policy" }),
    networkEmpty: t({
      "zh-CN": "该账号未设置网络策略。",
      "zh-HK": "該帳號未設定網絡策略。",
      en: "No network policy configured for this account.",
    }),
    expand: t({ "zh-CN": "展开", "zh-HK": "展開", en: "Expand" }),
    collapse: t({ "zh-CN": "收起", "zh-HK": "收起", en: "Collapse" }),

    devicesTitle: t({
      "zh-CN": "应用该策略集的设备",
      "zh-HK": "套用該策略集的裝置",
      en: "Devices using this policy",
    }),
    devicesEmpty: t({
      "zh-CN": "暂无设备应用此策略集。",
      "zh-HK": "暫無裝置套用此策略集。",
      en: "No device uses this policy yet.",
    }),
    devicesMore: t({
      "zh-CN": "另有 {rest} 台设备未列出。",
      "zh-HK": "另有 {rest} 台裝置未列出。",
      en: "{rest} more devices not listed.",
    }),
    roleMaster: t({ "zh-CN": "主控", "zh-HK": "主控", en: "Master" }),
    roleMember: t({ "zh-CN": "成员", "zh-HK": "成員", en: "Member" }),
    neverSeen: t({ "zh-CN": "从未上线", "zh-HK": "從未上線", en: "Never seen" }),

    viewAllDevices: t({
      "zh-CN": "查看全部设备",
      "zh-HK": "檢視全部裝置",
      en: "View all devices",
    }),
    deviceStatusActive: t({ "zh-CN": "在线", "zh-HK": "線上", en: "Active" }),
    deviceStatusSuspended: t({ "zh-CN": "已挂起", "zh-HK": "已暫停", en: "Suspended" }),
    deviceStatusRemoved: t({ "zh-CN": "已移除", "zh-HK": "已移除", en: "Removed" }),
    receiptsTitle: t({
      "zh-CN": "应用回执（最近 10 条）",
      "zh-HK": "套用回執（最近 10 條）",
      en: "Apply receipts (latest 10)",
    }),
    receiptsEmpty: t({
      "zh-CN": "暂无回执。设备拉取并应用策略后会回传结果。",
      "zh-HK": "暫無回執。裝置拉取並套用策略後會回傳結果。",
      en: "No receipts yet. Devices report after pulling and applying the policy.",
    }),
    rColDevice: t({ "zh-CN": "设备", "zh-HK": "裝置", en: "Device" }),
    rColRevision: t({ "zh-CN": "策略版本", "zh-HK": "策略版本", en: "Revision" }),
    rColResult: t({ "zh-CN": "结果", "zh-HK": "結果", en: "Result" }),
    rColConflicts: t({ "zh-CN": "冲突数", "zh-HK": "衝突數", en: "Conflicts" }),
    rColApplied: t({ "zh-CN": "回执时间", "zh-HK": "回執時間", en: "Reported at" }),

    deactivateAction: t({ "zh-CN": "停用策略集", "zh-HK": "停用策略集", en: "Deactivate policy" }),
    deactivateTitle: t({ "zh-CN": "停用策略集", "zh-HK": "停用策略集", en: "Deactivate policy" }),
    deactivateDesc: t({
      "zh-CN": "停用后设备将不再应用该策略集；条目与网络策略保留，可重新启用。",
      "zh-HK": "停用後裝置將不再套用該策略集；條目與網絡策略保留，可重新啟用。",
      en: "Devices stop applying this policy. Entries and network policy are kept and can be re-enabled.",
    }),
    confirmNameLabel: t({
      "zh-CN": "输入策略集名称以确认",
      "zh-HK": "輸入策略集名稱以確認",
      en: "Type the policy name to confirm",
    }),
    reasonLabel: t({
      "zh-CN": "停用原因（可选）",
      "zh-HK": "停用原因（可選）",
      en: "Reason (optional)",
    }),
    reasonPlaceholder: t({
      "zh-CN": "例如：账号注销前的临时停用",
      "zh-HK": "例如：帳號註銷前的臨時停用",
      en: "e.g. temporary suspension before account closure",
    }),
    cancel: t({ "zh-CN": "取消", "zh-HK": "取消", en: "Cancel" }),
    confirm: t({ "zh-CN": "确认停用", "zh-HK": "確認停用", en: "Deactivate" }),
    busy: t({ "zh-CN": "处理中…", "zh-HK": "處理中…", en: "Working…" }),
    toastDeactivated: t({
      "zh-CN": "策略集已停用",
      "zh-HK": "策略集已停用",
      en: "Policy deactivated",
    }),
    errConfirmMismatch: t({
      "zh-CN": "名称不一致，请逐字核对后再试。",
      "zh-HK": "名稱不一致，請逐字核對後再試。",
      en: "The name does not match. Check it and try again.",
    }),
    errGeneric: t({
      "zh-CN": "操作失败，请稍后重试。",
      "zh-HK": "操作失敗，請稍後重試。",
      en: "Action failed. Retry later.",
    }),
    errAlreadyArchived: t({
      "zh-CN": "该策略集已处于停用状态，请刷新查看。",
      "zh-HK": "該策略集已處於停用狀態，請重新整理檢視。",
      en: "This policy is already archived. Refresh to see it.",
    }),
    errEntriesLoad: t({
      "zh-CN": "条目加载失败，已保留当前列表，可重试。",
      "zh-HK": "條目載入失敗，已保留目前列表，可重試。",
      en: "Failed to load entries. The current list is kept — try again.",
    }),
    noticeDeactivated: t({
      "zh-CN": "策略集已停用：设备将不再应用该策略集，条目与网络策略已保留。",
      "zh-HK": "策略集已停用：裝置將不再套用該策略集，條目與網路策略已保留。",
      en: "Policy archived: devices no longer apply it; entries and network policy are kept.",
    }),
    dismiss: t({ "zh-CN": "关闭提示", "zh-HK": "關閉提示", en: "Dismiss" }),
  },
} satisfies Dictionary;

export default policyDetailContent;
