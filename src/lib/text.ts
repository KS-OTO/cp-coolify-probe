/**
 * 文本展示值的统一收窄（issue #210：no-base-to-string）。
 *
 * @param value - 任意来源的展示值（Intlayer 节点、DB 列、unknown）
 * @param fallback - 无法形成可读文本时的回落值
 * @returns 可读字符串；不会把普通对象格式化成 `[object Object]`
 */
export function displayText(value: unknown, fallback = ""): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  return Array.isArray(value)
    ? value.map((item) => displayText(item)).join(", ")
    : nodeText(value, fallback);
}

/**
 * 非空文本回退：空字符串与 null/undefined 都使用 fallback。
 *
 * @param value - 候选文本
 * @param fallback - 回退文本
 * @returns 非空文本
 */
export function nonEmpty(value: string | null | undefined, fallback: string): string {
  if (value) return value;
  return fallback;
}

/**
 * 读取 Intlayer 节点的 value；普通对象返回 fallback。
 *
 * @param value - 非原始值对象
 * @param fallback - 无 value 字段时的回落值
 * @returns 节点文本或 fallback
 */
function nodeText(value: object, fallback: string): string {
  const inner: unknown = Reflect.get(value, "value");
  return inner === value || inner === undefined ? fallback : displayText(inner, fallback);
}
