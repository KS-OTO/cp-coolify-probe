/**
 * 邮件 E2E 事件断言（等待/消费/Mailpit 查询），从 email-harness 拆出。
 *
 * @remarks 依赖 email-harness-crypto 与 email-worker-runner；调用方仍可从 email-harness 统一导入。
 */
import { withE2ESql } from "./e2e-db";
import { withTimeout } from "./e2e-env";
import {
  authEmailRecipientContext,
  authEmailVariablesContext,
  decryptEmailPayload,
} from "./email-harness-crypto";
import type { AuthEmailScenario } from "./email-harness-types";
import { runEmailWorkerOnce } from "./email-worker-runner";
import { extractTextBody, type MailpitPart } from "./mime-decode";

/** Mailpit HTTP API 基址（与 email-harness 同口径） */
const MAILPIT_API = process.env.E2E_MAILPIT_API ?? "http://127.0.0.1:8025";

/** 等待中的邮件事件（解密后的断言视图） */
export interface AuthEmailEventView {
  id: string;
  scenario: string;
  recipient: string;
  locale: string | null;
  status: string;
  variables: Record<string, unknown>;
}

/**
 * 轮询等待「scenario + recipient」匹配的 outbox 行并解密断言视图。
 *
 * @param scenario - 场景键
 * @param recipient - 收件地址（大小写不敏感；DB 密文解密后比对）
 * @param since - 时间窗下界（避免命中历史同名地址行）
 * @param timeoutMs - 轮询上限
 */
export async function waitForAuthEmailEvent(
  scenario: AuthEmailScenario,
  recipient: string,
  since = new Date(Date.now() - 120_000),
  timeoutMs = 20_000,
): Promise<AuthEmailEventView> {
  const deadline = Date.now() + timeoutMs;
  const target = recipient.trim().toLowerCase();
  for (;;) {
    const found = await findAuthEmailEvent(scenario, target, since);
    if (found) return found;
    if (Date.now() > deadline) {
      throw new Error(
        `auth_email_events 超时未见 scenario=${scenario} recipient=${target}（自 ${since.toISOString()}）`,
      );
    }
    await Bun.sleep(400);
  }
}

/** 单次扫描（找到返回视图，否则 null）——消费循环也用 */
async function findAuthEmailEvent(
  scenario: AuthEmailScenario,
  recipientLower: string,
  since: Date,
): Promise<AuthEmailEventView | null> {
  const rows = await withE2ESql(
    async (sql) => sql`
    select id, scenario, locale, status, recipient_encrypted, variables_encrypted
    from auth_email_events
    where scenario = ${scenario} and created_at >= ${since.toISOString()}
    order by created_at desc limit 50
  `,
  );
  for (const row of rows) {
    const id = String(row.id);
    const recipient = await decryptEmailPayload(
      String(row.recipient_encrypted),
      authEmailRecipientContext(id),
    ).catch(() => null);
    if (recipient?.toLowerCase() !== recipientLower) continue;
    const variablesJson = await decryptEmailPayload(
      String(row.variables_encrypted),
      authEmailVariablesContext(id),
    ).catch(() => null);
    if (!variablesJson) continue;
    return {
      id,
      scenario: String(row.scenario),
      recipient,
      locale: row.locale == null ? null : String(row.locale),
      status: String(row.status),
      variables: JSON.parse(variablesJson) as Record<string, unknown>,
    };
  }
  return null;
}

/**
 * 读取事件的验证/操作链接（outbox 变量中的 url）。
 *
 * @param eventId - auth_email_events.id
 */
export async function getVerificationUrl(eventId: string): Promise<string> {
  const rows = await withE2ESql(
    async (sql) => sql`
    select recipient_encrypted, variables_encrypted from auth_email_events where id = ${eventId}
  `,
  );
  const row = rows[0];
  if (!row) throw new Error(`auth_email_events 行不存在：${eventId}`);
  const recipient = await decryptEmailPayload(
    String(row.recipient_encrypted),
    authEmailRecipientContext(eventId),
  );
  const variables = JSON.parse(
    await decryptEmailPayload(String(row.variables_encrypted), authEmailVariablesContext(eventId)),
  ) as Record<string, unknown>;
  const url = typeof variables.url === "string" ? variables.url : null;
  if (!url) throw new Error(`事件 ${eventId}（recipient=${recipient}）variables 无 url`);
  return url;
}

/** 消费结果 */
export interface ConsumeResult {
  /** 终态或放弃时状态：sent | dead | 其它（pending/processing） */
  status: string;
  lastErrorCode: string | null;
  attempts: number;
  /** 子进程 worker 各轮结果（诊断用） */
  workerRounds: string[];
}

/** 目标事件当前投递状态视图 */
interface EventStateView {
  status: string;
  lastErrorCode: string | null;
  attempts: number;
}

/** 读取目标事件状态（missing=行不存在，视作终态停止）。 */
async function readEventState(eventId: string): Promise<EventStateView> {
  const row = await withE2ESql(
    async (sql) => sql`
    select status, last_error_code, attempts from auth_email_events where id = ${eventId}
  `,
  );
  const current = row[0];
  return {
    status: current ? String(current.status) : "missing",
    lastErrorCode: current?.last_error_code == null ? null : String(current.last_error_code),
    attempts: current ? Number(current.attempts) : 0,
  };
}

/** 停止消费条件：终态（sent/dead/missing）、SMTP 特征码首败即定型
 * （SSRF 护栏拒绝私网 host——不再耗尽退避预算）、或预算耗尽。 */
function shouldStopConsume(view: EventStateView, deadlinePassed: boolean): boolean {
  if (view.status === "sent" || view.status === "dead" || view.status === "missing") return true;
  if ((view.lastErrorCode ?? "").startsWith("SMTP_")) return true;
  if (view.lastErrorCode === "EMAIL_OPERATION_FAILED") return true;
  return deadlinePassed;
}

/**
 * 单次消费：经子进程 `email-worker-once.ts` 复用生产 worker 处理队列，
 * 直至目标事件进入 sent/dead 或预算耗尽。
 *
 * @param eventId - auth_email_events.id
 * @param timeoutMs - 总预算（含退避重投等待）
 */
export async function consumeAuthEmailEvent(
  eventId: string,
  timeoutMs = 150_000,
): Promise<ConsumeResult> {
  const deadline = Date.now() + timeoutMs;
  const workerRounds: string[] = [];
  for (;;) {
    workerRounds.push(...(await runEmailWorkerOnce()));
    const view = await readEventState(eventId);
    if (shouldStopConsume(view, Date.now() > deadline)) {
      return { ...view, workerRounds };
    }
    await Bun.sleep(2_000);
  }
}

/** Mailpit 检索结果 */
export interface MailpitHit {
  id: string;
  subject: string;
}

/**
 * 按收件地址检索 Mailpit 收件箱（v1 messages，客户端过滤 To）。
 *
 * @param recipient - 精确收件地址
 */
export async function findMailpitMessage(recipient: string): Promise<MailpitHit | null> {
  const res = await withTimeout(Bun.fetch(`${MAILPIT_API}/api/v1/messages?limit=200`), 5_000);
  if (!res.ok) throw new Error(`Mailpit list ${res.status}`);
  const json = (await res.json()) as {
    messages?: Array<{ ID: string; Subject?: string; To?: Array<{ Address?: string }> }>;
  };
  const target = recipient.trim().toLowerCase();
  for (const msg of json.messages ?? []) {
    const to = (msg.To ?? []).some((addr) => addr.Address?.toLowerCase() === target);
    if (to) return { id: msg.ID, subject: msg.Subject ?? "" };
  }
  return null;
}

/**
 * 断言 Mailpit 已收件的正文包含事件 outbox 变量里的真实 URL。
 *
 * @param messageId - Mailpit 消息 ID
 * @param url - 期望出现于正文的链接（来自 auth_email_events 解密变量）
 */
export async function mailpitBodyContainsUrl(messageId: string, url: string): Promise<boolean> {
  const body = await mailpitMessageBody(messageId);
  const normalized = body.replace(/\s+/g, "");
  // HTML 正文会把查询串的 & 转义为 &amp;；文本/HTML 两种渲染都要命中
  const candidates = [url, url.replace(/&/g, "&amp;"), url.replace(/&/g, "&#38;")];
  return candidates.some((candidate) => normalized.includes(candidate.replace(/\s+/g, "")));
}

/** 取 Mailpit 单条消息的解码正文（v1 message JSON；v1 raw 兜底）。 */
async function mailpitMessageBody(messageId: string): Promise<string> {
  try {
    const res = await withTimeout(Bun.fetch(`${MAILPIT_API}/api/v1/message/${messageId}`), 5_000);
    if (res.ok) {
      // Mailpit v1 message：正文既可能在顶层 Text/HTML（常见），也可能在 Parts 中
      const json = (await res.json()) as {
        Text?: string;
        HTML?: string;
        Parts?: MailpitPart[];
      };
      if (typeof json.Text === "string" && json.Text.length > 0) return json.Text;
      if (typeof json.HTML === "string" && json.HTML.length > 0) return json.HTML;
      const text = extractTextBody(json.Parts ?? []);
      if (text) return text;
    }
  } catch {
    /* fallthrough */
  }
  const raw = await withTimeout(Bun.fetch(`${MAILPIT_API}/api/v1/message/${messageId}/raw`), 5_000);
  if (!raw.ok) throw new Error(`Mailpit message ${messageId} 不可读（${raw.status}）`);
  return await raw.text();
}
