/**
 * 邮箱脱敏（v2.0 页面设计红线 P06-001 / P11-002）。
 *
 * 设计口径：回显只能出现「首字符 + `***` + `@域名`」，完整地址不得进入 HTML。
 * 无法解析为 `local@domain` 的输入一律退化成 `***`，宁可少显示也不泄漏。
 *
 * @param email - 原始邮箱地址
 * @returns 脱敏后的地址；无法解析时返回 `"***"`
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf("@");

  if (at <= 0 || at === trimmed.length - 1) return "***";

  return `${trimmed.slice(0, 1)}***@${trimmed.slice(at + 1)}`;
}
