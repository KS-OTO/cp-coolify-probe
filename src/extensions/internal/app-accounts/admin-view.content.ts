/**
 * A12「APP 用户」三语字典（内部层 content，不参与导出面）。
 *
 * 与 `src/extensions/internal/app-accounts/admin-view.tsx` 一一对应：
 * 视图里出现的每个 `content.*` 都必须在此声明，缺键会在运行时渲染为空。
 */
import { t, type Dictionary } from "intlayer";

/** 字典键（字面量直接写在 `key` 处以满足 i18n 校验；视图与测试引用本常量，避免各处硬编码） */
export const ADMIN_APP_ACCOUNTS_DICT_KEY = "admin-app-accounts";

const appAccountsAdminContent = {
  key: "admin-app-accounts",
  content: {
    title: t({ "zh-CN": "APP 用户", "zh-HK": "APP 用戶", en: "APP Users" }),
    description: t({
      "zh-CN":
        "APP 端登录账号的账号 ID、设备数、防护配置与统计同意概览。侧栏「用户数据」是 v1 规则文件，本页是 v2 APP 账号，两者不同域。",
      "zh-HK":
        "APP 端登入帳號的帳號 ID、裝置數、防護配置與統計同意概覽。側欄「用戶數據」是 v1 規則文件，本頁是 v2 APP 帳號，兩者不同域。",
      en: "APP sign-in accounts with device counts, protection policy and consent state. “User Rule Data” in the sidebar is v1 rule files — a different domain.",
    }),
    goToStaffUsers: t({
      "zh-CN": "员工账号管理",
      "zh-HK": "員工帳號管理",
      en: "Staff accounts",
    }),
    loading: t({ "zh-CN": "加载中…", "zh-HK": "載入中…", en: "Loading…" }),
    retry: t({ "zh-CN": "重试", "zh-HK": "重試", en: "Retry" }),

    forbiddenTitle: t({
      "zh-CN": "无权查看 APP 用户",
      "zh-HK": "無權查看 APP 用戶",
      en: "No access to APP users",
    }),
    forbiddenDesc: t({
      "zh-CN": "需要 internal:app-accounts:view 权限，请让管理员分配角色。",
      "zh-HK": "需要 internal:app-accounts:view 權限，請讓管理員分配角色。",
      en: "Requires the internal:app-accounts:view permission. Ask an administrator for the role.",
    }),
    errorTitle: t({
      "zh-CN": "加载失败",
      "zh-HK": "載入失敗",
      en: "Failed to load",
    }),
    errorDesc: t({
      "zh-CN": "服务暂时不可用，可稍后重试；若持续失败请联系维护者。",
      "zh-HK": "服務暫時不可用，可稍後重試；若持續失敗請聯繫維護者。",
      en: "The service is temporarily unavailable. Retry later; contact the maintainer if it persists.",
    }),

    emptyTitle: t({
      "zh-CN": "还没有 APP 账号",
      "zh-HK": "還沒有 APP 帳號",
      en: "No APP accounts yet",
    }),
    emptyDesc: t({
      "zh-CN": "用户首次在 APP 端登录后，账号会出现在这里。",
      "zh-HK": "用戶首次在 APP 端登入後，帳號會出現在這裡。",
      en: "Accounts appear here after users sign in on the APP for the first time.",
    }),
    noResultTitle: t({
      "zh-CN": "没有符合条件的账号",
      "zh-HK": "沒有符合條件的帳號",
      en: "No matching accounts",
    }),
    noResultDesc: t({
      "zh-CN": "请放宽筛选条件，或清除全部筛选后重试。",
      "zh-HK": "請放寬篩選條件，或清除全部篩選後重試。",
      en: "Relax the filters, or clear them all and try again.",
    }),
    clearFilters: t({
      "zh-CN": "清除筛选",
      "zh-HK": "清除篩選",
      en: "Clear filters",
    }),

    searchPlaceholder: t({
      "zh-CN": "账号 ID / 展示名 / 邮箱（≥2 字符）",
      "zh-HK": "帳號 ID / 展示名 / 電郵（≥2 字元）",
      en: "Account ID / name / email (≥2 chars)",
    }),
    filterConsent: t({
      "zh-CN": "统计同意",
      "zh-HK": "統計同意",
      en: "Consent",
    }),
    consentAll: t({ "zh-CN": "全部", "zh-HK": "全部", en: "All" }),
    consentGranted: t({ "zh-CN": "已授权", "zh-HK": "已授權", en: "Granted" }),
    consentRevoked: t({ "zh-CN": "已撤回", "zh-HK": "已撤回", en: "Revoked" }),
    consentNone: t({ "zh-CN": "未表态", "zh-HK": "未表態", en: "Not declared" }),
    filterPolicy: t({
      "zh-CN": "防护配置",
      "zh-HK": "防護配置",
      en: "Policy",
    }),
    policyAll: t({ "zh-CN": "全部", "zh-HK": "全部", en: "All" }),
    filterFrom: t({ "zh-CN": "建档起", "zh-HK": "建檔起", en: "Created from" }),
    filterTo: t({ "zh-CN": "建档止", "zh-HK": "建檔止", en: "Created to" }),

    colAccountId: t({ "zh-CN": "账号 ID", "zh-HK": "帳號 ID", en: "Account ID" }),
    colDisplayName: t({ "zh-CN": "展示名", "zh-HK": "展示名", en: "Name" }),
    colEmail: t({ "zh-CN": "邮箱", "zh-HK": "電郵", en: "Email" }),
    colDevices: t({
      "zh-CN": "设备(活跃/总)",
      "zh-HK": "裝置(活躍/總)",
      en: "Devices (active/all)",
    }),
    colPolicy: t({ "zh-CN": "防护配置", "zh-HK": "防護配置", en: "Policy" }),
    colConsent: t({ "zh-CN": "统计同意", "zh-HK": "統計同意", en: "Consent" }),
    colIdp: t({ "zh-CN": "身份源", "zh-HK": "身份源", en: "IdP" }),
    colLastAuth: t({ "zh-CN": "最后认证", "zh-HK": "最後認證", en: "Last sign-in" }),
    colCreatedAt: t({ "zh-CN": "建档时间", "zh-HK": "建檔時間", en: "Created" }),
    colActions: t({ "zh-CN": "操作", "zh-HK": "操作", en: "Actions" }),
    actionView: t({ "zh-CN": "查看", "zh-HK": "查看", en: "View" }),
    copy: t({ "zh-CN": "复制", "zh-HK": "複製", en: "Copy" }),

    unnamed: t({ "zh-CN": "未命名", "zh-HK": "未命名", en: "Unnamed" }),
    policyActive: t({ "zh-CN": "启用中", "zh-HK": "啟用中", en: "Active" }),
    policyArchived: t({ "zh-CN": "已停用", "zh-HK": "已停用", en: "Archived" }),
    policyNone: t({ "zh-CN": "无", "zh-HK": "無", en: "None" }),
    consentSummaryGranted: t({ "zh-CN": "授权", "zh-HK": "授權", en: "granted" }),
    consentSummaryRevoked: t({ "zh-CN": "撤回", "zh-HK": "撤回", en: "revoked" }),
    notDeclared: t({ "zh-CN": "未表态", "zh-HK": "未表態", en: "not declared" }),
    neverAuthed: t({ "zh-CN": "从未认证", "zh-HK": "從未認證", en: "Never" }),

    totalCount: t({ "zh-CN": "共", "zh-HK": "共", en: "Total" }),
    totalCappedSuffix: t({
      "zh-CN": " 条（已达上限，请用筛选收窄）",
      "zh-HK": " 條（已達上限，請用篩選收窄）",
      en: " (capped — narrow the filters)",
    }),
    loadMore: t({ "zh-CN": "加载更多", "zh-HK": "載入更多", en: "Load more" }),
  },
} satisfies Dictionary;

export default appAccountsAdminContent;
