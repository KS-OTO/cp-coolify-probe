import "server-only";
import {
  claimAuthEmailEvent,
  failAuthEmailEvent,
  markAuthEmailEventSent,
  rescheduleAuthEmailEvent,
  type ClaimedAuthEmailEvent,
} from "@/data/email";

import { decryptEmailSecret } from "./crypto";
import { MAX_TOTAL_DELIVERY_ATTEMPTS, sendTemplateEmailAttempt } from "./gateway-sender";
import type { SendTemplateEmailInput } from "./service";

export const AUTH_EMAIL_WORKER_DEFAULTS = {
  /** 租约需覆盖最坏 SMTP 时长（DNS+连接+问候+发送，约 35s），避免并发 worker 重发 */
  leaseMs: 120_000,
  /** 单次逻辑投递的全局尝试上限（与网关发送面一致） */
  maxAttempts: MAX_TOTAL_DELIVERY_ATTEMPTS,
  baseRetryMs: 5_000,
  maxRetryMs: 5 * 60_000,
} as const;

export type AuthEmailWorkerResult = "idle" | "sent" | "rescheduled" | "dead";

function retryDelayMs(attempts: number, baseRetryMs: number, maxRetryMs: number): number {
  return Math.min(baseRetryMs * 2 ** Math.max(0, attempts - 1), maxRetryMs);
}

function normalizeVariables(value: unknown): SendTemplateEmailInput["variables"] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value;
}

async function decodeEvent(event: ClaimedAuthEmailEvent): Promise<SendTemplateEmailInput | null> {
  try {
    const [recipient, serializedVariables] = await Promise.all([
      decryptEmailSecret(event.recipientEncrypted, `auth-email-event:${event.id}:recipient`),
      decryptEmailSecret(event.variablesEncrypted, `auth-email-event:${event.id}:variables`),
    ]);
    const variables = normalizeVariables(JSON.parse(serializedVariables));
    if (!recipient || !variables) return null;
    return {
      source: event.source,
      sourceId: event.id,
      scenario: event.scenario,
      recipient,
      ...(event.locale ? { locale: event.locale } : {}),
      variables,
    };
  } catch {
    return null;
  }
}

interface WorkerOptions {
  now?: Date;
  leaseMs?: number;
  maxAttempts?: number;
  baseRetryMs?: number;
  maxRetryMs?: number;
}

type WorkerOptionsResolved = Required<
  Pick<WorkerOptions, "maxAttempts" | "baseRetryMs" | "maxRetryMs">
>;

async function handleOutcome(
  event: ClaimedAuthEmailEvent,
  outcome: Awaited<ReturnType<typeof sendTemplateEmailAttempt>>,
  now: Date,
  options: WorkerOptionsResolved,
): Promise<AuthEmailWorkerResult> {
  if (outcome.status === "sent") {
    await markAuthEmailEventSent(event.id, now);
    return "sent";
  }
  if (outcome.status === "dead") {
    await failAuthEmailEvent(event.id, outcome.errorCode);
    return "dead";
  }
  if (outcome.status === "retry") {
    // 同一账号指数退避，游标记住已尝试次数
    await rescheduleAuthEmailEvent({
      id: event.id,
      errorCode: outcome.errorCode,
      attempts: event.attempts,
      maxAttempts: options.maxAttempts,
      availableAt: new Date(
        now.getTime() + retryDelayMs(event.attempts, options.baseRetryMs, options.maxRetryMs),
      ),
      routing: { priority: outcome.priority, routeAttempts: outcome.attemptNo },
    });
    return event.attempts >= options.maxAttempts ? "dead" : "rescheduled";
  }
  // advance：重试预算耗尽/账号不可用，立即切下一优先级（不额外退避）
  await rescheduleAuthEmailEvent({
    id: event.id,
    errorCode: outcome.errorCode,
    attempts: event.attempts,
    maxAttempts: options.maxAttempts,
    availableAt: now,
    routing: { priority: outcome.nextPriority, routeAttempts: 0 },
  });
  return event.attempts >= options.maxAttempts ? "dead" : "rescheduled";
}

/** 领取并处理一个认证邮件事件；路由切换/重试由持久化游标驱动。 */
export async function processNextAuthEmailEvent(
  options: WorkerOptions = {},
): Promise<AuthEmailWorkerResult> {
  const now = options.now ?? new Date();
  const leaseMs = options.leaseMs ?? AUTH_EMAIL_WORKER_DEFAULTS.leaseMs;
  const maxAttempts = options.maxAttempts ?? AUTH_EMAIL_WORKER_DEFAULTS.maxAttempts;
  const baseRetryMs = options.baseRetryMs ?? AUTH_EMAIL_WORKER_DEFAULTS.baseRetryMs;
  const maxRetryMs = options.maxRetryMs ?? AUTH_EMAIL_WORKER_DEFAULTS.maxRetryMs;
  const event = await claimAuthEmailEvent(leaseMs, now);
  if (!event) return "idle";

  const input = await decodeEvent(event);
  if (!input) {
    await failAuthEmailEvent(event.id, "INVALID_EVENT_PAYLOAD");
    return "dead";
  }

  const outcome = await sendTemplateEmailAttempt(input, {
    priority: event.currentPriority,
    attemptsOnRoute: event.routeAttempts,
    now,
  }).catch(() => ({
    status: "retry" as const,
    errorCode: "EMAIL_OPERATION_FAILED" as const,
    priority: event.currentPriority ?? 1,
    attemptNo: event.routeAttempts,
  }));

  return handleOutcome(event, outcome, now, { maxAttempts, baseRetryMs, maxRetryMs });
}
