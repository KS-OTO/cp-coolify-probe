import { displayText } from "./text";
/**
 * 数据库时间戳归一（驱动无关）。
 *
 * `postgres.js` 在简单查询协议下把 `timestamptz` 以 `YYYY-MM-DD HH:mm:ss.ssss+08`
 * 文本返回，扩展协议下返回 `Date`。管理面契约（`z.iso.datetime()`）与游标编码
 * 只接受规范化 ISO 串，故统一在数据层收口，避免换驱动/换代理（PgBouncer）后
 * 页面 500「服务响应校验失败」。
 */

/**
 * 把驱动返回的时间戳转成 ISO 8601。
 *
 * @param value - 驱动返回值（`Date`、ISO 串、PG 文本或 null）
 * @returns ISO 串；空值或不可解析返回 null
 */
export function toIsoTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(displayText(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
