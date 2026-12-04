/**
 * 测试侧 MIME 传输编码解码（A-09 邮件正文断言用，纯函数）。
 *
 * nodemailer 默认对 text/html 使用 quoted-printable、长内容用 base64；
 * Mailpit 的 Part.Content 保留传输编码原文，断言「正文包含 outbox 变量里的
 * URL」前必须先解码。本模块只处理认证邮件模板需要的最小集：QP / base64 / 7bit。
 */

/** quoted-printable：软换行 `=\r?\n` 与 `=XX` 转义；按 UTF-8 字节序列还原多字节字符。 */
export function decodeQuotedPrintable(input: string): string {
  const cleaned = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const char = cleaned[i] as string;
    const hex = cleaned.slice(i + 1, i + 3);
    if (char === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      bytes.push(cleaned.charCodeAt(i));
    }
  }
  return Buffer.from(new Uint8Array(bytes)).toString("utf8");
}

/** 按 Headers['content-transfer-encoding'] 解码一段 Part 正文。 */
export function decodePartContent(content: string, transferEncoding: string | undefined): string {
  const encoding = (transferEncoding ?? "7bit").toLowerCase().trim();
  if (encoding === "base64") {
    try {
      return Buffer.from(content, "base64").toString("utf8");
    } catch {
      return content;
    }
  }
  if (encoding === "quoted-printable") return decodeQuotedPrintable(content);
  return content;
}

/** Mailpit /api/v1/message/{ID} 的 Parts 元素（结构宽容：字段可缺失）。 */
export interface MailpitPart {
  PartID?: string;
  Headers?: Record<string, string[]>;
  Content?: string;
}

/** Part Headers 大小写不敏感取值（Mailpit 序列化键形随版本漂移）。 */
function headerOf(part: MailpitPart, name: string): string | undefined {
  const headers = part.Headers;
  if (!headers) return undefined;
  const exact = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(exact)) return exact[0];
  const ci = Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  return Array.isArray(ci) ? ci[0] : undefined;
}

/**
 * 拼接所有 text/* Part 的解码正文（跳过附件）。
 *
 * @param parts - Mailpit message.Parts
 */
export function extractTextBody(parts: readonly MailpitPart[]): string {
  const out: string[] = [];
  for (const part of parts) {
    const contentType = headerOf(part, "content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("text/")) continue;
    if (typeof part.Content !== "string") continue;
    out.push(decodePartContent(part.Content, headerOf(part, "content-transfer-encoding")));
  }
  return out.join("\n");
}
