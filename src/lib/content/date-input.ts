/**
 * datetime-local 输入工具（#2 体验审查：时间预设与禁选过去）。
 *
 * - `nowLocalInputValue()`：当前本地时间（min 约束值）
 * - `defaultEndsAtValue()`：新增默认结束时间（未来 14 天、00:00 本地）
 * - `isoToLocalInputValue(iso)`：UTC ISO → datetime-local 本地值（编辑回填）
 */

/** 两位补零 */
const pad = (n: number) => String(n).padStart(2, "0");

/** Date → datetime-local 本地值（无时区漂移；pad 稳定输出） */
function toLocalInputValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 当前本地时间（datetime-local min 约束：禁选过去） */
export function nowLocalInputValue(): string {
  return toLocalInputValue(new Date());
}

/**
 * 新增默认结束时间：未来 14 天、00:00（本地）。
 *
 * 在表单 state 初始化器调用（每次打开重建，非模块级常量——避免过期默认值）。
 */
export function defaultEndsAtValue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  d.setHours(0, 0, 0, 0);
  return toLocalInputValue(d);
}

/** UTC ISO → datetime-local 本地值（防编辑往返时区漂移） */
export function isoToLocalInputValue(iso: string): string {
  return toLocalInputValue(new Date(iso));
}
