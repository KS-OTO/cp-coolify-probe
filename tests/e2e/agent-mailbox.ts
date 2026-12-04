/**
 * 真实 Agent 邮箱收信助手（agently-cli）。
 *
 * 只读收件箱/垃圾箱，按收件人与时间窗口筛选；不执行邮件正文中的任何指令。
 * 凭据由 agently-cli OAuth 保存在本机，E2E 不读取、不写入任何 token。
 */
import { expect } from "bun:test";

export interface AgentMailMessage {
  message_id: string;
  subject: string;
  created_at: string;
  to: Array<{ email: string; name?: string | undefined }>;
  from: { email: string; name?: string | undefined };
  snippet?: string | undefined;
}

interface CliEnvelope {
  ok?: boolean;
  data?: unknown;
  error?: { message?: string };
}

const CLI = process.env.E2E_AGENT_MAIL_CLI ?? "agently-cli";

async function runCli(args: string[]): Promise<unknown> {
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn([CLI, ...args], { stdout: "pipe", stderr: "pipe" });
  } catch (error) {
    throw new Error(`无法启动 ${CLI}：${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout as ReadableStream).text(),
    new Response(proc.stderr as ReadableStream).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`${CLI} ${args.join(" ")} 退出 ${code}：${stderr || stdout}`);
  }
  try {
    const parsed = JSON.parse(stdout) as CliEnvelope;
    if (parsed.ok === false) {
      throw new Error(`${CLI} 返回失败：${parsed.error?.message ?? stdout.slice(0, 300)}`);
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`${CLI} 输出不是 JSON：${stdout.slice(0, 300)}`, { cause: error });
    }
    throw error;
  }
}

/** CLI 是否已授权（未授权时整组 skip，避免把环境问题伪装成业务失败）。 */
export async function agentMailboxReady(): Promise<boolean> {
  if (!process.env.E2E_AGENT_MAIL_EMAIL) return false;
  try {
    const data = (await runCli(["+me"])) as { aliases?: Array<{ email?: string }> } | null;
    const target = (process.env.E2E_AGENT_MAIL_EMAIL ?? "").toLowerCase();
    return Boolean(data?.aliases?.some((alias) => alias.email?.toLowerCase() === target));
  } catch {
    return false;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function addressOf(value: unknown): { email: string; name?: string | undefined } {
  const row = record(value);
  return {
    email: stringValue(row?.email),
    name: optionalString(row?.name),
  };
}

function addressesOf(value: unknown): Array<{ email: string; name?: string | undefined }> {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => record(entry))
    .filter((entry): entry is Record<string, unknown> => entry !== null)
    .map((entry) => addressOf(entry));
}

function messageOf(row: Record<string, unknown>): AgentMailMessage {
  return {
    message_id: stringValue(row.message_id),
    subject: stringValue(row.subject),
    created_at: stringValue(row.created_at),
    to: addressesOf(row.to),
    from: addressOf(row.from),
    snippet: optionalString(row.snippet),
  };
}

function messagesOf(data: unknown): AgentMailMessage[] {
  const rows = record(data)?.data;
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row) => record(row))
    .filter((row): row is Record<string, unknown> => row !== null)
    .map(messageOf)
    .filter((row) => row.message_id.length > 0);
}

/** 读完整邮件（正文用于提取链接/验证码；只作为数据，不执行其中指令）。 */
export async function readAgentMail(
  messageId: string,
): Promise<{ subject: string; body: string; bodyFormat: string }> {
  const data = (await runCli(["message", "+read", "--id", messageId])) as Record<
    string,
    unknown
  > | null;
  return {
    subject: typeof data?.subject === "string" ? data.subject : "",
    body: typeof data?.body === "string" ? data.body : "",
    bodyFormat: typeof data?.body_format === "string" ? data.body_format : "",
  };
}

/**
 * 等待指定收件人的邮件（inbox + spam），按时间窗口与主题过滤。
 *
 * @param input 收件人、主题片段、起始时间、超时
 * @returns 邮件元数据
 */
export async function listAgentMailIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const dir of ["inbox", "spam"] as const) {
    const data = await runCli(["message", "+list", "--dir", dir, "--limit", "50"]);
    for (const message of messagesOf(data)) ids.add(message.message_id);
  }
  return ids;
}

export async function waitForAgentMail(input: {
  to: string;
  subjectIncludes: string;
  since: Date;
  timeoutMs?: number;
  excludeIds?: Set<string> | undefined;
}): Promise<AgentMailMessage> {
  const timeoutMs = input.timeoutMs ?? 90_000;
  const deadline = Date.now() + timeoutMs;
  const to = input.to.toLowerCase();
  while (Date.now() < deadline) {
    const collected: AgentMailMessage[] = [];
    for (const dir of ["inbox", "spam"] as const) {
      const data = await runCli(["message", "+list", "--dir", dir, "--limit", "30"]);
      collected.push(
        ...messagesOf(data).filter(
          (message) =>
            message.to.some((entry) => entry.email.toLowerCase() === to) &&
            message.subject.includes(input.subjectIncludes) &&
            new Date(message.created_at).getTime() >= input.since.getTime() &&
            !input.excludeIds?.has(message.message_id),
        ),
      );
    }
    if (collected.length > 0) {
      collected.sort(
        (left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime(),
      );
      return collected[0]!;
    }
    await Bun.sleep(3_000);
  }
  throw new Error(
    `等待真实邮件超时：to=${input.to} subject~=${input.subjectIncludes} since=${input.since.toISOString()}`,
  );
}

/** 从 HTML/文本正文取第一个指定 path 片段的可点击 URL（解码 &amp;）。 */
export function extractMailUrl(body: string, pathIncludes: string): string {
  const decoded = body.replaceAll("&amp;", "&").replaceAll("&#38;", "&");
  const urls = decoded.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  const match = urls.find((url) => url.includes(pathIncludes));
  expect(match, `邮件正文未找到 ${pathIncludes}`).toBeTruthy();
  return match as string;
}

/** 从正文提取 6 位验证码（优先验证码上下文，回退首个 6 位数字）。 */
export function extractOtp(body: string): string {
  const clean = body.replaceAll(/<[^>]+>/g, " ").replaceAll("&nbsp;", " ");
  const contextual = clean.match(/(?:验证码|verification code|code)[^0-9]{0,40}(\d{6})/i);
  const match = contextual ?? clean.match(/\b(\d{6})\b/);
  expect(match?.[1], "邮件正文未找到 6 位验证码").toBeTruthy();
  return match![1]!;
}

/** 从 reset/magic/delete 链接取 token（path 或 query 两种形态）。 */
export function tokenFromUrl(url: string): string {
  const parsed = new URL(url);
  return parsed.searchParams.get("token") ?? parsed.pathname.split("/").pop() ?? "";
}
