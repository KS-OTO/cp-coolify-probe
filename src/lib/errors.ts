/**
 * 未知异常的结构化读取（issue #210：no-unsafe-type-assertion）。
 */

/**
 * 读取 Node 调用的 errno code。
 *
 * @param error - 捕获的未知异常
 * @returns errno code；非对象或无字符串 code 时 undefined
 */
export function errnoCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code: unknown = Reflect.get(error, "code");
  return typeof code === "string" ? code : undefined;
}
