import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";
import { dbRows } from "@/db/rows";
import { authEmailEvents, emailGatewayRoutes, emailProviders } from "@/db/schema/email";
import { users } from "@/db/schema/users";
import {
  decryptEmailSecret,
  encryptEmailSecret,
  type EncryptEmailSecret,
} from "@/lib/email/crypto";
import type {
  AuthEmailEventScenario,
  EmailDeliverySource,
  EmailManagementSource,
} from "@/lib/email/domain";

export type { AuthEmailEventScenario } from "@/lib/email/domain";

export interface AuthEmailEventInput {
  source: Extract<EmailDeliverySource, "better_auth">;
  scenario: AuthEmailEventScenario;
  recipient: string;
  locale?: string;
  variables: Record<string, unknown>;
}

/**
 * 认证邮件事件写入通道：
 * - adapter 事务（`db.transaction` 回调参数）——与认证操作同提交边界（原子，sign-up 等）；
 * - 连接池单例 `db`——事务上下文缺失端点（issue #77：reset-password 的
 *   onPasswordReset 在 better-auth adapter 事务外执行）的降级通道，单语句写入
 *   自带事务，成败独立于认证主流程。两者 `insert` 签名一致，可安全收窄使用。
 */
type EmailTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;
export interface AuthEmailEventWriter {
  insert(input: AuthEmailEventInput): Promise<{ id: string }>;
}

export function createAuthEmailEventWriter(tx: EmailTransaction): AuthEmailEventWriter {
  return { insert: (input) => insertAuthEmailEvent(tx, input) };
}

/**
 * 写入认证邮件事件（写入通道见 {@link EmailTransaction}）。
 *
 * @remarks
 * 事务通道下只有事务提交后 worker 才能观察到（与认证操作原子）；
 * 降级通道（连接池单例）下单语句独立提交。
 * 收件地址和 token/url 等变量均以 EMAIL_CREDENTIALS_KEY 加密，队列表不保存明文。
 */
export async function insertAuthEmailEvent(
  tx: EmailTransaction,
  input: AuthEmailEventInput,
  encrypt: EncryptEmailSecret = encryptEmailSecret,
): Promise<{ id: string }> {
  const id = nanoid(21);
  const [recipientEncrypted, variablesEncrypted] = await Promise.all([
    encrypt(input.recipient.trim().toLowerCase(), `auth-email-event:${id}:recipient`),
    encrypt(JSON.stringify(input.variables), `auth-email-event:${id}:variables`),
  ]);
  await tx.insert(authEmailEvents).values({
    id,
    source: input.source,
    scenario: input.scenario,
    recipientEncrypted,
    ...(input.locale ? { locale: input.locale } : {}),
    variablesEncrypted,
  });
  return { id };
}

export interface ClaimedAuthEmailEvent {
  id: string;
  source: "better_auth";
  scenario: AuthEmailEventScenario;
  recipientEncrypted: string;
  locale: string | null;
  variablesEncrypted: string;
  attempts: number;
  /** 当前路由已尝试次数 */
  routeAttempts: number;
  /** 当前路由优先级游标 */
  currentPriority: number | null;
}

/** 原子领取一个待发送事件；过期 processing lease 可被重新领取。 */
export async function claimAuthEmailEvent(
  leaseMs: number,
  now = new Date(),
): Promise<ClaimedAuthEmailEvent | null> {
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);
  // Bun + postgres.js 组合下，sql 模板插值的原始 Date 直传驱动会抛
  // ERR_INVALID_ARG_TYPE（ERR_INVALID_ARG_TYPE: Received an instance of Date）。
  // 统一序列化为 ISO 字符串——与 drizzle timestamp 列的 mapToDriverValue 行为一致。
  const nowSql = now.toISOString();
  const leaseExpiresAtSql = leaseExpiresAt.toISOString();
  const rows = await db.execute(sql<ClaimedAuthEmailEvent>`
    WITH candidate AS (
      SELECT id
      FROM ${authEmailEvents}
      WHERE
        (${authEmailEvents.status} = 'pending' AND ${authEmailEvents.availableAt} <= ${nowSql})
        OR (${authEmailEvents.status} = 'processing' AND ${authEmailEvents.leaseExpiresAt} <= ${nowSql})
      ORDER BY ${authEmailEvents.createdAt}
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    UPDATE ${authEmailEvents} AS event
    SET
      status = 'processing',
      attempts = event.attempts + 1,
      lease_expires_at = ${leaseExpiresAtSql},
      last_error_code = NULL
    FROM candidate
    WHERE event.id = candidate.id
    RETURNING
      event.id,
      event.source,
      event.scenario,
      event.recipient_encrypted AS "recipientEncrypted",
      event.locale,
      event.variables_encrypted AS "variablesEncrypted",
      event.attempts,
      event.route_attempts AS "routeAttempts",
      event.current_priority AS "currentPriority"
  `);
  return dbRows<ClaimedAuthEmailEvent>(rows)[0] ?? null;
}

export async function markAuthEmailEventSent(id: string, now = new Date()): Promise<void> {
  await db
    .update(authEmailEvents)
    .set({ status: "sent", leaseExpiresAt: null, lastErrorCode: null, sentAt: now })
    .where(and(eq(authEmailEvents.id, id), eq(authEmailEvents.status, "processing")));
}

/** 重新排队参数（对象入参收敛参数数量）。 */
export interface RescheduleAuthEmailEventInput {
  id: string;
  errorCode: string;
  attempts: number;
  maxAttempts: number;
  availableAt: Date;
  /** 路由游标（优先级与当前路由已尝试次数）；缺省保留原值 */
  routing?: { priority?: number | null; routeAttempts?: number };
}

export async function rescheduleAuthEmailEvent({
  id,
  errorCode,
  attempts,
  maxAttempts,
  availableAt,
  routing,
}: RescheduleAuthEmailEventInput): Promise<void> {
  await db
    .update(authEmailEvents)
    .set({
      status: attempts >= maxAttempts ? "dead" : "pending",
      leaseExpiresAt: null,
      lastErrorCode: errorCode,
      ...(attempts < maxAttempts ? { availableAt } : {}),
      ...(routing
        ? {
            ...(routing.priority !== undefined ? { currentPriority: routing.priority } : {}),
            ...(routing.routeAttempts !== undefined
              ? { routeAttempts: routing.routeAttempts }
              : {}),
          }
        : {}),
    })
    .where(and(eq(authEmailEvents.id, id), eq(authEmailEvents.status, "processing")));
}

export async function failAuthEmailEvent(id: string, errorCode: string): Promise<void> {
  await db
    .update(authEmailEvents)
    .set({ status: "dead", leaseExpiresAt: null, lastErrorCode: errorCode })
    .where(and(eq(authEmailEvents.id, id), eq(authEmailEvents.status, "processing")));
}

export interface EmailProviderInput {
  sourceId: EmailManagementSource;
  name: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
  replyTo: string | null;
  maxRetries: number;
}

export type EmailProviderUpdateInput = Partial<EmailProviderInput>;

export interface EmailProviderDTO {
  id: string;
  sourceId: EmailManagementSource;
  name: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromAddress: string;
  fromName: string;
  replyTo: string | null;
  maxRetries: number;
  enabled: boolean;
  /** 网关路由优先级；未接入网关为 null */
  gatewayPriority: number | null;
  passwordConfigured: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface EmailProviderConnection {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
  replyTo: string | null;
  maxRetries: number;
}

const providerProjection = {
  id: emailProviders.id,
  sourceId: emailProviders.sourceId,
  name: emailProviders.name,
  host: emailProviders.host,
  port: emailProviders.port,
  secure: emailProviders.secure,
  username: emailProviders.username,
  fromAddress: emailProviders.fromAddress,
  fromName: emailProviders.fromName,
  replyTo: emailProviders.replyTo,
  maxRetries: emailProviders.maxRetries,
  enabled: emailProviders.enabled,
  passwordConfigured: sql<boolean>`char_length(${emailProviders.passwordEncrypted}) > 0`,
  createdAt: emailProviders.createdAt,
  updatedAt: emailProviders.updatedAt,
};

function toProviderDTO(row: ProviderListRow): EmailProviderDTO {
  return { ...row, gatewayPriority: row.gatewayPriority ?? null };
}

/** 列表/详情投影：额外左连网关路由表，读优先级（未接入为 null） */
const providerListProjection = {
  ...providerProjection,
  gatewayPriority: emailGatewayRoutes.priority,
};

type ProviderListRow = Omit<EmailProviderDTO, "gatewayPriority"> & {
  gatewayPriority: number | null;
};

function toProviderListDTO(row: ProviderListRow): EmailProviderDTO {
  return { ...row, gatewayPriority: row.gatewayPriority ?? null };
}

/** 列出安全 SMTP DTO；永不选择密码密文。 */
export async function listEmailProviders(): Promise<EmailProviderDTO[]> {
  const rows = await db
    .select(providerListProjection)
    .from(emailProviders)
    .leftJoin(emailGatewayRoutes, eq(emailGatewayRoutes.providerId, emailProviders.id))
    .orderBy(desc(emailProviders.createdAt));
  return rows.map(toProviderListDTO);
}

/** 按 ID 读取安全 SMTP DTO（管理面详情与启用态校验）。 */
export async function getEmailProvider(id: string): Promise<EmailProviderDTO | null> {
  const [row] = await db
    .select(providerListProjection)
    .from(emailProviders)
    .leftJoin(emailGatewayRoutes, eq(emailGatewayRoutes.providerId, emailProviders.id))
    .where(eq(emailProviders.id, id))
    .limit(1);
  return row ? toProviderListDTO(row) : null;
}

const emailProviderConnectionProjection = {
  host: emailProviders.host,
  port: emailProviders.port,
  secure: emailProviders.secure,
  username: emailProviders.username,
  id: emailProviders.id,
  passwordEncrypted: emailProviders.passwordEncrypted,
  fromAddress: emailProviders.fromAddress,
  fromName: emailProviders.fromName,
  replyTo: emailProviders.replyTo,
  maxRetries: emailProviders.maxRetries,
};

async function toEmailProviderConnection(
  row: Omit<EmailProviderConnection, "password"> & { id: string; passwordEncrypted: string },
): Promise<EmailProviderConnection> {
  const { id, passwordEncrypted, ...connection } = row;
  try {
    return {
      ...connection,
      password: await decryptEmailSecret(passwordEncrypted, `email-provider:${id}:password`),
    };
  } catch {
    throw new Error("EMAIL_CREDENTIAL_DECRYPT_FAILED");
  }
}

/** 按邮箱读取用户语言偏好（用于验证码等无用户对象的邮件本地化）；找不到返回 null。 */
export async function getUserLocaleByEmail(email: string): Promise<string | null> {
  const [row] = await db
    .select({ locale: users.locale })
    .from(users)
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1);
  return row?.locale ?? null;
}

/** 按 ID 读取最小连接凭据，用于管理员连接检测或指定服务测试。 */
export async function getEmailProviderConnection(
  id: string,
): Promise<EmailProviderConnection | null> {
  const [row] = await db
    .select(emailProviderConnectionProjection)
    .from(emailProviders)
    .where(eq(emailProviders.id, id))
    .limit(1);
  return row ? toEmailProviderConnection(row) : null;
}

const providerReturningProjection = {
  ...providerProjection,
  gatewayPriority: sql<number | null>`NULL`,
};

/** 新建 SMTP 服务；密码在入库前加密，创建不隐式启用。 */
export async function createEmailProvider(input: EmailProviderInput): Promise<EmailProviderDTO> {
  const id = nanoid(21);
  const passwordEncrypted = await encryptEmailSecret(
    input.password,
    `email-provider:${id}:password`,
  );
  const [row] = await db
    .insert(emailProviders)
    .values({
      id,
      sourceId: input.sourceId,
      name: input.name,
      host: input.host,
      port: input.port,
      secure: input.secure,
      username: input.username,
      passwordEncrypted,
      fromAddress: input.fromAddress,
      fromName: input.fromName,
      replyTo: input.replyTo ?? null,
      maxRetries: input.maxRetries,
      enabled: false,
    })
    .returning(providerReturningProjection);
  if (!row) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
  return toProviderDTO(row);
}

/** 更新 SMTP 服务；密码缺失时保留现有密文。 */
export async function updateEmailProvider(
  id: string,
  input: EmailProviderUpdateInput,
): Promise<EmailProviderDTO> {
  const updates: Record<string, unknown> = { updatedAt: new Date() };
  for (const key of [
    "sourceId",
    "name",
    "host",
    "port",
    "secure",
    "username",
    "fromAddress",
    "fromName",
    "replyTo",
    "maxRetries",
  ] as const) {
    if (input[key] !== undefined) updates[key] = input[key];
  }
  if (input.password)
    updates.passwordEncrypted = await encryptEmailSecret(
      input.password,
      `email-provider:${id}:password`,
    );
  const [row] = await db
    .update(emailProviders)
    .set(updates)
    .where(eq(emailProviders.id, id))
    .returning(providerReturningProjection);
  if (!row) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
  return toProviderDTO(row);
}

/** 兼容桥：旧“唯一启用”语义映射为网关仅勾选该账号（priority=1）。 */
export async function setActiveEmailProvider(id: string | null): Promise<EmailProviderDTO | null> {
  if (id === null) {
    // 空网关会让认证邮件全部不可投递；停用请改由邮件网关逐条取消勾选并保留兜底账号
    throw new Error("CONFLICT");
  }
  const { getEmailGatewaySettings, listEmailGatewayRoutes, saveEmailGateway } =
    await import("@/data/email-gateway");
  const [{ timezone }, provider] = await Promise.all([
    getEmailGatewaySettings(),
    getEmailProvider(id),
  ]);
  if (!provider) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
  // 兼容旧 API：把账号追加为最低优先级路由，保留既有网关配置
  const existing = await listEmailGatewayRoutes();
  const routes = existing.map((route) => ({
    providerId: route.providerId,
    priority: route.priority,
    dailyLimit: route.dailyLimit,
    maxRetries: route.maxRetries,
  }));
  if (!routes.some((route) => route.providerId === provider.id)) {
    const nextPriority = Math.max(0, ...routes.map((route) => route.priority)) + 1;
    if (nextPriority > 100) throw new Error("CONFLICT");
    routes.push({
      providerId: provider.id,
      priority: nextPriority,
      dailyLimit: 300,
      maxRetries: provider.maxRetries,
    });
  }
  await saveEmailGateway({ timezone, routes });
  return getEmailProvider(id);
}

export async function deleteEmailProvider(id: string): Promise<void> {
  const [{ isProviderInGateway }, [provider]] = await Promise.all([
    import("@/data/email-gateway"),
    db
      .select({ id: emailProviders.id })
      .from(emailProviders)
      .where(eq(emailProviders.id, id))
      .limit(1),
  ]);
  if (!provider) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
  if (await isProviderInGateway(id)) throw new Error("PROVIDER_IN_USE");
  await db.delete(emailProviders).where(eq(emailProviders.id, id));
}

export {
  getEnabledEmailScenario,
  listEmailManagementSources,
  listEmailScenarios,
  listEmailTemplates,
  setActiveEmailManagementSource,
  updateEmailScenario,
} from "./email-catalog";
