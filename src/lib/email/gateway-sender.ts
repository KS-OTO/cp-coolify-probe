/**
 * 邮件网关发送路由：按优先级尝试、每日额度跳过、单账号重试后切换。
 *
 * worker 每个 tick 只调用一次 {@link sendTemplateEmailAttempt}，由持久化游标
 * 决定下一 tick 继续同账号重试还是切换账号；管理员直发走 {@link sendTemplateEmail}
 * 在同一请求内串行尝试（受全局尝试上限保护）。
 */
/* oxlint-disable no-await-in-loop -- 故障切换必须按优先级串行尝试 */
import "server-only";
import {
  getEmailGatewaySettings,
  getFirstGatewayRoute,
  getGatewayRouteByPriority,
  getNextGatewayRouteAfter,
  type EmailGatewayRouteConnection,
} from "@/data/email-gateway";
import {
  confirmGatewayQuota,
  releaseGatewayQuota,
  reserveGatewayQuota,
} from "@/data/email-gateway-usage";
import { formatGatewayUsageDate } from "@/lib/email/gateway-time";

import {
  isAccountNonRetryableError,
  isTaskFatalError,
  prepareTemplateEmail,
  recordDeliveryFailure,
  recordPreparationFailure,
  sendPreparedWithRoute,
  type EmailDeliveryErrorCode,
  type PreparedEmail,
  type SendTemplateEmailInput,
  type SendTemplateEmailResult,
} from "./service";

/** 单次逻辑投递的全局尝试上限（覆盖 100 路由 × 6 次重试仍有余量） */
export const MAX_TOTAL_DELIVERY_ATTEMPTS = 600;

const DECRYPT_ERROR = "EMAIL_CREDENTIAL_DECRYPT_FAILED";

export interface GatewayAttemptOptions {
  /** 上一 tick 的路由优先级；空=从第一档开始 */
  priority?: number | null;
  /** 当前路由已尝试次数 */
  attemptsOnRoute?: number;
  now?: Date;
}

export type GatewayAttemptOutcome =
  | { status: "sent"; priority: number; messageId: string | null }
  | { status: "retry"; errorCode: EmailDeliveryErrorCode; priority: number; attemptNo: number }
  | {
      status: "advance";
      errorCode: EmailDeliveryErrorCode;
      fromPriority: number;
      nextPriority: number;
    }
  | { status: "dead"; errorCode: EmailDeliveryErrorCode };

function toDeliveryRoute(route: EmailGatewayRouteConnection) {
  return {
    id: route.id,
    gatewayId: route.gatewayId,
    providerId: route.providerId,
    providerName: route.providerName,
    priority: route.priority,
    host: route.providerHost,
    port: route.port,
    secure: route.secure,
    username: route.username,
    password: route.password,
    fromAddress: route.fromAddress,
    fromName: route.fromName,
    replyTo: route.replyTo,
  };
}

/**
 * 按游标解析首条路由：优先同优先级，其次下一档。
 *
 * @remarks 不回绕到第一条：游标路由被删除/重排后回绕会重复投递给已试账号。
 */
async function resolveStartRoute(
  priority: number | null | undefined,
): Promise<EmailGatewayRouteConnection | null> {
  if (priority == null) {
    try {
      return await getFirstGatewayRoute();
    } catch (error) {
      // 首条路由凭据损坏：从 0 之后找下一条可用路由
      if (isDecryptError(error)) return getNextGatewayRouteAfter(0);
      throw error;
    }
  }
  try {
    return (
      (await getGatewayRouteByPriority(priority)) ?? (await getNextGatewayRouteAfter(priority))
    );
  } catch (error) {
    // 游标账号凭据损坏：跳过该账号，改从下一优先级开始
    if (isDecryptError(error)) return getNextGatewayRouteAfter(priority);
    throw error;
  }
}

/** 读取下一档可用路由；凭据损坏的账号已被 DAL 跳过，全部不可用时终止。 */
async function nextRouteAfter(priority: number): Promise<EmailGatewayRouteConnection | null> {
  try {
    return await getNextGatewayRouteAfter(priority);
  } catch (error) {
    if (error instanceof Error && error.message === DECRYPT_ERROR) return null;
    throw error;
  }
}

type RouteSendOutcome =
  | { kind: "sent"; messageId: string | null }
  | { kind: "retry"; errorCode: EmailDeliveryErrorCode }
  | { kind: "advance"; errorCode: EmailDeliveryErrorCode; nextPriority: number }
  | { kind: "dead"; errorCode: EmailDeliveryErrorCode };

/** 在单个账号上发起一次 SMTP 尝试，并按额度确认/释放。 */
async function trySendOnRoute(
  prepared: PreparedEmail,
  route: EmailGatewayRouteConnection,
  attemptNo: number,
  reservationId: string,
): Promise<RouteSendOutcome> {
  const result = await sendPreparedWithRoute(prepared, toDeliveryRoute(route), attemptNo);
  if (result.ok) {
    try {
      await confirmGatewayQuota(reservationId);
    } catch {
      // SMTP 已接受：额度确认失败不得触发重发；过期预留会按已发送保守记账
    }
    return { kind: "sent", messageId: result.messageId };
  }
  await releaseGatewayQuota(reservationId);
  if (isTaskFatalError(result.errorCode)) return { kind: "dead", errorCode: result.errorCode };
  const canRetry = !isAccountNonRetryableError(result.errorCode) && attemptNo <= route.maxRetries;
  if (canRetry) return { kind: "retry", errorCode: result.errorCode };
  // 本账号重试预算耗尽/不可重试：切下一优先级（由调用方决定何时尝试）
  const next = await nextRouteAfter(route.priority);
  if (!next) return { kind: "dead", errorCode: result.errorCode };
  return { kind: "advance", errorCode: result.errorCode, nextPriority: next.priority };
}

/** 把单账号失败结果映射为本次 worker 决策。 */
function toAttemptOutcome(
  outcome: Exclude<RouteSendOutcome, { kind: "sent" }>,
  priority: number,
  attemptNo: number,
): GatewayAttemptOutcome {
  if (outcome.kind === "retry") {
    return { status: "retry", errorCode: outcome.errorCode, priority, attemptNo };
  }
  if (outcome.kind === "dead") return { status: "dead", errorCode: outcome.errorCode };
  return {
    status: "advance",
    errorCode: outcome.errorCode,
    fromPriority: priority,
    nextPriority: outcome.nextPriority,
  };
}

/**
 * 使用已渲染邮件执行一次路由决策（至多一次 SMTP 调用）。
 *
 * @param prepared - 已渲染邮件
 * @param options - 路由游标
 * @returns 本次结果与下一次游标
 */
async function attemptPreparedEmail(
  prepared: PreparedEmail,
  options: GatewayAttemptOptions = {},
): Promise<GatewayAttemptOutcome> {
  const now = options.now ?? new Date();
  let route = await resolveStartRoute(options.priority);
  if (!route) {
    return {
      status: "dead",
      errorCode: options.priority == null ? "NO_ACTIVE_PROVIDER" : "ALL_ROUTES_EXHAUSTED",
    };
  }
  let attemptsOnRoute = options.attemptsOnRoute ?? 0;

  while (route) {
    const usageDate = formatGatewayUsageDate(now, route.timezone);
    const reservationId = await reserveGatewayQuota({
      gatewayId: prepared.gatewayId,
      providerId: route.providerId,
      usageDate,
      dailyLimit: route.dailyLimit,
      now,
    });

    if (!reservationId) {
      // 额度耗尽：不发起 SMTP，记 skipped，继续下一优先级
      await recordDeliveryFailure(prepared, toDeliveryRoute(route), "DAILY_QUOTA_EXHAUSTED");
      const next = await nextRouteAfter(route.priority);
      if (!next) return { status: "dead", errorCode: "ALL_ROUTES_EXHAUSTED" };
      route = next;
      attemptsOnRoute = 0;
      continue;
    }

    const attemptNo = attemptsOnRoute + 1;
    const outcome = await trySendOnRoute(prepared, route, attemptNo, reservationId);
    if (outcome.kind === "sent") {
      return { status: "sent", priority: route.priority, messageId: outcome.messageId };
    }
    return toAttemptOutcome(outcome, route.priority, attemptNo);
  }

  return { status: "dead", errorCode: "ALL_ROUTES_EXHAUSTED" };
}

function isDecryptError(error: unknown): boolean {
  return error instanceof Error && error.message === DECRYPT_ERROR;
}

/** 尝试执行路由决策；全部路由凭据损坏时收敛为死信而非无限重试。 */
async function attemptWithDecryptGuard(
  prepared: PreparedEmail,
  options: GatewayAttemptOptions,
): Promise<GatewayAttemptOutcome> {
  try {
    return await attemptPreparedEmail(prepared, options);
  } catch (error) {
    if (isDecryptError(error)) {
      return { status: "dead", errorCode: "EMAIL_CREDENTIAL_DECRYPT_FAILED" };
    }
    throw error;
  }
}

/**
 * worker 单次尝试：解析配置/渲染一次，按持久化游标做一次路由决策。
 *
 * @param input - 邮件入参
 * @param options - 路由游标
 * @returns 结果（sent/retry/advance/dead）
 */
export async function sendTemplateEmailAttempt(
  input: SendTemplateEmailInput,
  options: GatewayAttemptOptions = {},
): Promise<GatewayAttemptOutcome> {
  const gateway = await getEmailGatewaySettings();
  const prepared = await prepareTemplateEmail(input, gateway.id);
  if (!prepared.ok) {
    await recordPreparationFailure(input, {
      deliveryId: prepared.deliveryId,
      recipientHash: prepared.recipientHash,
      errorCode: prepared.errorCode,
    });
    return { status: "dead", errorCode: prepared.errorCode };
  }
  return attemptWithDecryptGuard(prepared.prepared, options);
}

/**
 * 管理员直发/测试：同一请求内按网关顺序尝试，受全局尝试上限保护。
 *
 * @param input - 邮件入参
 * @returns 最终结果
 */
export async function sendTemplateEmail(
  input: SendTemplateEmailInput,
): Promise<SendTemplateEmailResult> {
  const gateway = await getEmailGatewaySettings();
  const prepared = await prepareTemplateEmail(input, gateway.id);
  if (!prepared.ok) {
    await recordPreparationFailure(input, {
      deliveryId: prepared.deliveryId,
      recipientHash: prepared.recipientHash,
      errorCode: prepared.errorCode,
    });
    return { ok: false, errorCode: prepared.errorCode };
  }

  let priority: number | null = null;
  let attemptsOnRoute = 0;
  let totalAttempts = 0;
  let lastErrorCode: EmailDeliveryErrorCode = "NO_ACTIVE_PROVIDER";

  while (totalAttempts < MAX_TOTAL_DELIVERY_ATTEMPTS) {
    totalAttempts += 1;
    const outcome = await attemptWithDecryptGuard(prepared.prepared, {
      priority,
      attemptsOnRoute,
    });
    if (outcome.status === "sent") {
      return { ok: true, messageId: outcome.messageId };
    }
    if (outcome.status === "dead") {
      return { ok: false, errorCode: outcome.errorCode };
    }
    if (outcome.status === "retry") {
      lastErrorCode = outcome.errorCode;
      priority = outcome.priority;
      attemptsOnRoute = outcome.attemptNo;
      continue;
    }
    lastErrorCode = outcome.errorCode;
    priority = outcome.nextPriority;
    attemptsOnRoute = 0;
  }

  return { ok: false, errorCode: lastErrorCode };
}
