import { t } from "intlayer";

/** 三语文案简写（并入 admin-email 字典）。 */
const g = (zhCN: string, zhHK: string, en: string) => t({ "zh-CN": zhCN, "zh-HK": zhHK, en });

/** 邮件网关与投递时间线文案（并入 admin-email 字典）。 */
export const gatewayCopy = {
  gateway: g("邮件网关", "郵件閘道", "Email Gateway"),
  gatewayDescription: g(
    "从 SMTP 账号池勾选发信账号，按优先级自动切换；额度耗尽或发送失败时交给下一账号",
    "從 SMTP 帳號池勾選寄信帳號，按優先級自動切換；額度耗盡或傳送失敗時交給下一帳號",
    "Pick senders from the SMTP pool and fail over by priority when quota is exhausted or delivery fails",
  ),
  gatewayTimezone: g("额度重置时区", "額度重設時區", "Quota reset timezone"),
  gatewayTimezoneHint: g(
    "每日上限按该时区的自然日 0 点重置",
    "每日上限按該時區的自然日 0 點重設",
    "Daily limits reset at midnight in this timezone",
  ),
  gatewayEnabledCount: g(
    "已启用 {{count}} 个账号",
    "已啟用 {{count}} 個帳號",
    "{{count}} account(s) enabled",
  ),
  gatewayEmpty: g(
    "还没有 SMTP 账号，请先在「发信通道」添加",
    "還沒有 SMTP 帳號，請先在「寄信通道」新增",
    "No SMTP accounts yet. Add one under Sending Channels first.",
  ),
  gatewayNotSelected: g("未接入网关", "未接入閘道", "Not in gateway"),
  gatewaySentToday: g(
    "今日 {{sent}} / {{limit}}",
    "今日 {{sent}} / {{limit}}",
    "Today {{sent}} / {{limit}}",
  ),
  gatewayPriority: g("优先级", "優先級", "Priority"),
  gatewayDailyLimit: g("每日上限", "每日上限", "Daily limit"),
  gatewayRetries: g("切换前重试次数", "切換前重試次數", "Retries before failover"),
  gatewayRetriesHint: g(
    "优先级 1~100，数值越小越先发；同一优先级不可重复。重试 0 表示失败后立即切换下一账号。",
    "優先級 1~100，數值越小越先寄；同一優先級不可重複。重試 0 表示失敗後立即切換下一帳號。",
    "Priority 1–100, lower sends first and must be unique. Retries 0 means fail over immediately after a failure.",
  ),
  gatewayPriorityConflict: g(
    "优先级不可重复，请调整后再保存",
    "優先級不可重複，請調整後再儲存",
    "Priorities must be unique. Adjust before saving.",
  ),
  gatewayNeedRoute: g(
    "至少保留一个 SMTP 账号，否则验证与重置密码邮件无法发送",
    "至少保留一個 SMTP 帳號，否則驗證與重設密碼郵件無法寄送",
    "Keep at least one SMTP account, or verification and password-reset emails cannot be delivered.",
  ),
  gatewaySave: g("保存网关", "儲存閘道", "Save gateway"),
  gatewaySaved: g("邮件网关已保存", "郵件閘道已儲存", "Gateway saved"),
  gatewaySaveFailed: g(
    "保存失败，请稍后重试",
    "儲存失敗，請稍後重試",
    "Save failed. Try again later.",
  ),
  gatewayLoadFailed: g("加载邮件网关失败", "載入郵件閘道失敗", "Failed to load email gateway"),
  loading: g("加载中…", "載入中…", "Loading…"),
  saving: g("保存中…", "儲存中…", "Saving…"),
  timelineRoute: g("账号", "帳號", "Account"),
  timelinePriority: g("优先级 {{priority}}", "優先級 {{priority}}", "Priority {{priority}}"),
  timelineAttemptNo: g("本账号第 {{n}} 次", "本帳號第 {{n}} 次", "Attempt {{n}} on account"),
  timelineDuration: g("耗时 {{ms}} ms", "耗時 {{ms}} ms", "{{ms}} ms"),
  timelineNoAttempts: g("暂无投递尝试记录", "暫無投遞嘗試記錄", "No delivery attempts yet"),
};
