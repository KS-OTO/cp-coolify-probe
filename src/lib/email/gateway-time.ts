/**
 * 邮件网关每日额度的时间口径。
 *
 * 网关按配置的 IANA 时区计算自然日；DB 只存 `YYYY-MM-DD`，不做时区转换。
 */

/** 常用时区（管理端下拉；仍接受任意合法 IANA 值） */
export const GATEWAY_TIMEZONES = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Singapore",
  "America/New_York",
  "Europe/London",
] as const;

/** 判断 IANA 时区是否合法（Intl 兜底）。 */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

/** 按指定时区取自然日 `YYYY-MM-DD`。 */
export function formatGatewayUsageDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: isValidTimeZone(timeZone) ? timeZone : "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: "year" | "month" | "day") =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
