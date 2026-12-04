import "server-only";
import { nanoid } from "nanoid";

import { toAbsoluteUrl, SITE_URL } from "@/config/seo";
import { getEnabledEmailScenario } from "@/data/email";
import { insertEmailDeliveryLog } from "@/data/email-logs";
import { getSetting } from "@/data/system-settings";

import {
  emailTemplateComponentByScenario,
  type EmailDeliverySource,
  type EmailScenarioKey,
} from "./domain";
import { DEFAULT_EMAIL_LOCALE, resolveEmailLocale, type EmailLocale } from "./localization";
import { hmacRecipient } from "./security";
import { sendSmtpMail, SmtpDeliveryError, type SmtpDeliveryErrorCode } from "./smtp";
import { EmailTemplateVariablesError, renderEmailTemplate } from "./templates";

export type EmailDeliveryErrorCode =
  | "NO_ACTIVE_PROVIDER"
  | "ALL_ROUTES_EXHAUSTED"
  | "DAILY_QUOTA_EXHAUSTED"
  | "SCENARIO_DISABLED"
  | "TEMPLATE_NOT_FOUND"
  | "TEMPLATE_VARIABLES_INVALID"
  | "RENDER_FAILED"
  | "EMAIL_CREDENTIAL_DECRYPT_FAILED"
  | "EMAIL_OPERATION_FAILED"
  | SmtpDeliveryErrorCode;

export interface SendTemplateEmailInput {
  source: EmailDeliverySource;
  sourceId?: string;
  scenario: EmailScenarioKey;
  recipient: string;
  locale?: string;
  variables: {
    appName?: string;
    url?: string;
    otp?: string;
    oldEmail?: string;
    newEmail?: string;
    timestamp?: Date | string;
    inviterName?: string;
    inviterEmail?: string;
    organizationName?: string;
    role?: string;
    ipAddress?: string;
    browser?: string;
    os?: string;
  };
}

export type SendTemplateEmailResult =
  | { ok: true; messageId: string | null }
  | { ok: false; errorCode: EmailDeliveryErrorCode };

/** 已在内存中完成渲染的邮件（一次投递只渲染一次，多路由复用） */
export interface PreparedEmail {
  input: SendTemplateEmailInput;
  /** 逻辑投递 ID（无 sourceId 的管理员直发也生成，便于时间线聚合） */
  deliveryId: string;
  recipientHash: string;
  scenario: EmailScenarioKey;
  subject: string;
  html: string;
  text: string;
  gatewayId: string;
}

export type PrepareEmailResult =
  | { ok: true; prepared: PreparedEmail }
  | { ok: false; errorCode: EmailDeliveryErrorCode; recipientHash: string; deliveryId: string };

/** 发送面使用的路由连接（避免 service 依赖 DAL 类型细节） */
export interface DeliveryRoute {
  id: string;
  gatewayId: string;
  providerId: string;
  providerName: string;
  priority: number;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
  replyTo: string | null;
}

/** 单次 SMTP 尝试结果（不含额度/切换决策） */
export type DeliveryAttemptResult =
  | { ok: true; messageId: string | null }
  | { ok: false; errorCode: EmailDeliveryErrorCode };

function selectSubject(
  template: { subjectZhCn: string; subjectZhHk: string; subjectEn: string },
  locale: EmailLocale,
  appName: string,
): string {
  let value = template.subjectZhCn;
  if (locale === "zh-HK") value = template.subjectZhHk;
  if (locale === "en") value = template.subjectEn;
  return value.replaceAll("{appName}", appName);
}

function reportDeliveryLogFailure(prepared: PreparedEmail, phase: string): void {
  console.error("[email-delivery-log-write-failed]", {
    phase,
    scenario: prepared.scenario,
    source: prepared.input.source,
    sourceId: prepared.deliveryId,
  });
}

/** 写入一次失败/跳过日志（含网关上下文，供时间线展示）。 */
export async function recordDeliveryFailure(
  prepared: PreparedEmail,
  route: DeliveryRoute | null,
  errorCode: string,
  attemptNo?: number,
): Promise<void> {
  try {
    await insertEmailDeliveryLog({
      source: prepared.input.source,
      sourceId: prepared.deliveryId,
      ...(route ? { providerId: route.providerId } : {}),
      gatewayId: prepared.gatewayId,
      ...(route ? { priority: route.priority, providerNameSnapshot: route.providerName } : {}),
      ...(attemptNo !== undefined ? { attemptNo } : {}),
      scenario: prepared.scenario,
      recipientHash: prepared.recipientHash,
      status: attemptNo === undefined ? "skipped" : "failed",
      errorCode,
    });
  } catch {
    reportDeliveryLogFailure(prepared, "failed");
  }
}

/** 写入配置级失败（场景/模板/渲染），无路由上下文。 */
export async function recordPreparationFailure(
  input: SendTemplateEmailInput,
  failure: {
    deliveryId: string;
    recipientHash: string;
    errorCode: EmailDeliveryErrorCode;
  },
): Promise<void> {
  try {
    await insertEmailDeliveryLog({
      source: input.source,
      sourceId: failure.deliveryId,
      scenario: input.scenario,
      recipientHash: failure.recipientHash,
      status: "failed",
      errorCode: failure.errorCode,
    });
  } catch {
    console.error("[email-delivery-log-write-failed]", {
      phase: "preparation",
      scenario: input.scenario,
      source: input.source,
      sourceId: failure.deliveryId,
    });
  }
}

/** 写入成功日志。 */
async function recordAccepted(
  prepared: PreparedEmail,
  route: DeliveryRoute,
  attemptNo: number,
  messageId: string | null,
  durationMs: number,
): Promise<void> {
  try {
    await insertEmailDeliveryLog({
      source: prepared.input.source,
      sourceId: prepared.deliveryId,
      providerId: route.providerId,
      gatewayId: prepared.gatewayId,
      priority: route.priority,
      attemptNo,
      providerNameSnapshot: route.providerName,
      durationMs,
      scenario: prepared.scenario,
      recipientHash: prepared.recipientHash,
      status: "accepted",
      ...(messageId ? { messageId } : {}),
    });
  } catch {
    reportDeliveryLogFailure(prepared, "accepted");
  }
}

function classifyDeliveryError(error: unknown): EmailDeliveryErrorCode {
  if (error instanceof SmtpDeliveryError) return error.code;
  if (error instanceof EmailTemplateVariablesError) return "TEMPLATE_VARIABLES_INVALID";
  return "RENDER_FAILED";
}

const TASK_FATAL_ERROR_CODES: ReadonlySet<EmailDeliveryErrorCode> = new Set([
  "SCENARIO_DISABLED",
  "TEMPLATE_NOT_FOUND",
  "TEMPLATE_VARIABLES_INVALID",
  "RENDER_FAILED",
]);

/** 任务级致命错误：换账号也无法成功，直接死信。 */
export function isTaskFatalError(code: EmailDeliveryErrorCode): boolean {
  return TASK_FATAL_ERROR_CODES.has(code);
}

const ACCOUNT_NON_RETRYABLE_ERROR_CODES: ReadonlySet<EmailDeliveryErrorCode> = new Set([
  "SMTP_AUTH_FAILED",
  "SMTP_CONNECT_FAILED",
  "SMTP_TLS_FAILED",
  "SMTP_DNS_FAILED",
  "SMTP_RECIPIENT_REJECTED",
]);

/** 账号级不可重试错误：同一账号重试无意义，立即切下一优先级。 */
export function isAccountNonRetryableError(code: EmailDeliveryErrorCode): boolean {
  return ACCOUNT_NON_RETRYABLE_ERROR_CODES.has(code);
}

/**
 * 解析场景/模板/站点配置并渲染一次。
 *
 * @remarks 渲染结果与路由无关；多账号切换复用同一份 HTML。
 */
export async function prepareTemplateEmail(
  input: SendTemplateEmailInput,
  gatewayId: string,
): Promise<PrepareEmailResult> {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  const recipientHash = await hmacRecipient(input.recipient, secret);
  const deliveryId = input.sourceId ?? nanoid(21);
  const configured = await getEnabledEmailScenario(input.scenario);
  if (!configured) {
    return { ok: false, errorCode: "SCENARIO_DISABLED", recipientHash, deliveryId };
  }
  if (configured.template.component !== emailTemplateComponentByScenario[input.scenario]) {
    return { ok: false, errorCode: "TEMPLATE_NOT_FOUND", recipientHash, deliveryId };
  }
  const [configuredAppName, configuredLogo, configuredSiteUrl, defaultLocaleSetting] =
    await Promise.all([
      getSetting("site.name"),
      getSetting("site.logo"),
      getSetting("site.url"),
      getSetting("email.defaultLocale"),
    ]);
  const appName = input.variables.appName ?? configuredAppName ?? "Open Template";
  const fallbackLocale = resolveEmailLocale(defaultLocaleSetting, DEFAULT_EMAIL_LOCALE);
  const locale = resolveEmailLocale(input.locale, fallbackLocale);
  const logoURL = resolveEmailLogoUrl(configuredLogo, configuredSiteUrl);
  try {
    const rendered = await renderEmailTemplate({
      scenario: input.scenario,
      recipient: input.recipient,
      appName,
      locale,
      ...(logoURL ? { logoURL } : {}),
      ...input.variables,
    });
    return {
      ok: true,
      prepared: {
        input,
        deliveryId,
        recipientHash,
        scenario: input.scenario,
        subject: selectSubject(configured.template, locale, appName),
        html: rendered.html,
        text: rendered.text,
        gatewayId,
      },
    };
  } catch (error) {
    return {
      ok: false,
      errorCode: classifyDeliveryError(error),
      recipientHash,
      deliveryId,
    };
  }
}

/**
 * 对指定路由执行一次 SMTP 尝试并写日志（不处理额度与切换）。
 */
export async function sendPreparedWithRoute(
  prepared: PreparedEmail,
  route: DeliveryRoute,
  attemptNo: number,
): Promise<DeliveryAttemptResult> {
  const startedAt = Date.now();
  try {
    const info = await sendSmtpMail(
      {
        host: route.host,
        port: route.port,
        secure: route.secure,
        username: route.username,
        password: route.password,
      },
      {
        fromAddress: route.fromAddress,
        fromName: route.fromName,
        replyTo: route.replyTo,
        to: prepared.input.recipient,
        subject: prepared.subject,
        html: prepared.html,
        text: prepared.text,
      },
    );
    const messageId = info.messageId || null;
    await recordAccepted(prepared, route, attemptNo, messageId, Date.now() - startedAt);
    return { ok: true, messageId };
  } catch (error) {
    const errorCode = classifyDeliveryError(error);
    // A-09 可观测性：投递失败必须留下可定位原因（此前只有 errorCode，排查需读库猜因）
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- 单模板串，无额外占位符注入
    console.error(
      `[email] delivery failed (${errorCode}; provider=${route.providerId}; scenario=${prepared.scenario}):`, // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring
      error instanceof Error ? error.message : error,
    );
    try {
      await insertEmailDeliveryLog({
        source: prepared.input.source,
        sourceId: prepared.deliveryId,
        providerId: route.providerId,
        gatewayId: prepared.gatewayId,
        priority: route.priority,
        attemptNo,
        providerNameSnapshot: route.providerName,
        durationMs: Date.now() - startedAt,
        scenario: prepared.scenario,
        recipientHash: prepared.recipientHash,
        status: "failed",
        errorCode,
      });
    } catch {
      reportDeliveryLogFailure(prepared, "failed");
    }
    return { ok: false, errorCode };
  }
}

/**
 * 兼容入口：按网关路由发送（实现见 gateway-sender）。
 *
 * @remarks 动态导入避免 service ↔ gateway-sender 的静态循环依赖。
 */
export async function sendTemplateEmail(
  input: SendTemplateEmailInput,
): Promise<SendTemplateEmailResult> {
  const { sendTemplateEmail: sendViaGateway } = await import("./gateway-sender");
  return sendViaGateway(input);
}

/**
 * 把系统设置里的 Logo 归一为邮件可用的绝对 URL。
 *
 * @param logo - `site.logo` 原值（绝对 URL 或站内相对路径）
 * @param siteUrl - `site.url` 原值
 * @returns 可嵌入邮件的 http(s) 绝对 URL；空值/非法协议返回 undefined
 */
function resolveEmailLogoUrl(
  logo: string | null | undefined,
  siteUrl: string | null | undefined,
): string | undefined {
  const value = logo?.trim();
  if (!value) return undefined;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^data:|^javascript:/i.test(value)) return undefined;
  return toAbsoluteUrl(value, siteUrl?.trim() || SITE_URL);
}
