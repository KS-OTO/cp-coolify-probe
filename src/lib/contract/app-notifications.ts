/**
 * App 通知读模型契约常量（P3-04：APP API-36 通知列表 / API-37 标记已读）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md:233-313`；`tasks/plan.md` P3-04。
 *
 * 口径：
 * - 通知保留 30 天，读取侧按 `expires_at > now` 过滤；
 * - `scope=self` = 账号级通知（`device_id IS NULL`）+ 本设备通知；`group` = 账号下全部；
 * - 分页默认 50、上限 50，游标不透明（keyset：`created_at` + `notificationId`）；
 * - 已读写入按通知 id 自然幂等，重复标记 `updatedCount=0`。
 */

/** 通知类别（`kind`，APP `06:260`） */
export const NOTIFICATION_KINDS = [
  "protection",
  "policy",
  "device",
  "subscription",
  "community",
  "groupAlert",
  "statsConsent",
] as const;

/** 通知类别类型 */
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** 通知来源（端侧本地缓存为 `local`，服务端只写 `cloud`） */
export const NOTIFICATION_SOURCES = ["local", "cloud"] as const;

/** 通知来源类型 */
export type NotificationSource = (typeof NOTIFICATION_SOURCES)[number];

/** 严重度（APP `06:260`） */
export const NOTIFICATION_SEVERITIES = ["info", "warning", "critical"] as const;

/** 严重度类型 */
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

/** 读取范围（`scope`） */
export const NOTIFICATION_SCOPES = ["self", "group"] as const;

/** 读取范围类型 */
export type NotificationScope = (typeof NOTIFICATION_SCOPES)[number];

/** 通知保留天数（APP `06:237`） */
export const NOTIFICATION_RETENTION_DAYS = 30;

/** 单页条数缺省值（APP `06:249`） */
export const NOTIFICATION_PAGE_SIZE = 50;

/** 单页条数上限（APP `06:249`） */
export const NOTIFICATION_PAGE_SIZE_MAX = 50;

/** 批量已读的 id 上限（APP `06:287`） */
export const NOTIFICATION_READ_IDS_MAX = 200;

/** 读接口频控：30 次/分钟（APP `06:272`） */
export const NOTIFICATION_READ_LIMIT_MAX = 30;

/** 写接口频控：30 次/分钟（APP `06:312`） */
export const NOTIFICATION_WRITE_LIMIT_MAX = 30;

/** 频控窗口（毫秒） */
export const NOTIFICATION_RATE_WINDOW_MS = 60_000;

/**
 * 是否为合法通知类别。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isNotificationKind(value: string): value is NotificationKind {
  return (NOTIFICATION_KINDS as readonly string[]).includes(value);
}

/**
 * 是否为合法读取范围。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isNotificationScope(value: string): value is NotificationScope {
  return (NOTIFICATION_SCOPES as readonly string[]).includes(value);
}
