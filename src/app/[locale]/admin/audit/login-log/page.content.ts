import { t, type Dictionary } from "intlayer";

/**
 * 登录日志页字典（admin-login-log）。
 *
 * 覆盖页面标题、列表列名与登录结果标签文案。
 */
const adminLoginLogContent = {
  key: "admin-login-log",
  content: {
    title: t({ "zh-CN": "登录日志", "zh-HK": "登入日誌", en: "Login Logs" }),
    colUserId: t({ "zh-CN": "用户 ID", "zh-HK": "用戶 ID", en: "User ID" }),
    colEmail: t({ "zh-CN": "邮箱", "zh-HK": "郵箱", en: "Email" }),
    colIp: t({ "zh-CN": "IP", "zh-HK": "IP", en: "IP" }),
    colUserAgent: t({ "zh-CN": "User-Agent", "zh-HK": "User-Agent", en: "User-Agent" }),
    colResult: t({ "zh-CN": "结果", "zh-HK": "結果", en: "Result" }),
    resultSuccess: t({ "zh-CN": "成功", "zh-HK": "成功", en: "Success" }),
    resultFailed: t({ "zh-CN": "失败", "zh-HK": "失敗", en: "Failed" }),
    colFailReason: t({ "zh-CN": "失败原因", "zh-HK": "失敗原因", en: "Failure Reason" }),
    colTime: t({ "zh-CN": "时间", "zh-HK": "時間", en: "Time" }),
    groupAccount: t({ "zh-CN": "账号信息", "zh-HK": "帳號資訊", en: "Account" }),
    groupClient: t({ "zh-CN": "网络与终端", "zh-HK": "網絡與終端", en: "Network & Client" }),
    groupOutcome: t({ "zh-CN": "结果与时间", "zh-HK": "結果與時間", en: "Result & Time" }),
  },
} satisfies Dictionary;

export default adminLoginLogContent;
