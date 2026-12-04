import "server-only";
import { desc, eq } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";
import {
  smsProviders,
  type SmsAuthType,
  type SmsMethod,
  type SmsProviderCode,
  type SmsScenario,
} from "@/db/schema/sms-providers";

import { decryptSmsSecret, encryptSmsSecret, smsSecretContext } from "./crypto";
import { SMS_DEFAULT_ENDPOINT, SmsDeliveryError } from "./domain";

/**
 * 短信供应商数据访问层（只读写 `sms_providers`）。
 *
 * - 公开 DTO 永不包含密钥明文：只回传 `secretConfigured` 布尔
 * - 密文解密只在「发送连接」读取路径发生，明文仅存在于本次调用内存
 * - 生效通道唯一：`enabled` 部分唯一索引保证并发切换后仍只有一行 true
 */

/** 管理端可见的供应商 DTO（无密钥） */
export interface SmsProviderDTO {
  id: string;
  code: SmsProviderCode;
  name: string;
  enabled: boolean;
  endpoint: string;
  method: SmsMethod;
  authType: SmsAuthType;
  accessKeyId: string;
  /** 密钥是否已配置（明文永不回传） */
  secretConfigured: boolean;
  signName: string;
  templateCode: string;
  scenario: SmsScenario;
  priority: number;
  createdAt: Date;
  updatedAt: Date;
}

/** 发送连接（含解密后的密钥；仅在发送调用栈内使用） */
export interface SmsProviderConnection {
  id: string;
  code: SmsProviderCode;
  endpoint: string;
  method: SmsMethod;
  accessKeyId: string;
  accessKeySecret: string;
  signName: string;
  templateCode: string;
  scenario: SmsScenario;
}

/** 新建/更新入参（secret 缺省表示保持现有密文） */
export interface SmsProviderWriteInput {
  name: string;
  endpoint?: string;
  method?: SmsMethod;
  accessKeyId: string;
  secret?: string;
  signName: string;
  templateCode: string;
  scenario: SmsScenario;
  priority?: number;
}

/** 列表/单条投影（密钥列不参与选择，只判断长度） */
const providerProjection = {
  id: smsProviders.id,
  code: smsProviders.code,
  name: smsProviders.name,
  enabled: smsProviders.enabled,
  endpoint: smsProviders.endpoint,
  method: smsProviders.method,
  authType: smsProviders.authType,
  accessKeyId: smsProviders.accessKeyId,
  signName: smsProviders.signName,
  templateCode: smsProviders.templateCode,
  scenario: smsProviders.scenario,
  priority: smsProviders.priority,
  createdAt: smsProviders.createdAt,
  updatedAt: smsProviders.updatedAt,
};

/**
 * 列出全部供应商（priority 升序，同权重按创建时间倒序）。
 *
 * @returns 无密钥的 DTO 列表
 */
export async function listSmsProviders(): Promise<SmsProviderDTO[]> {
  const rows = await db
    .select({ ...providerProjection, secretLength: smsProviders.secretEncrypted })
    .from(smsProviders)
    .orderBy(smsProviders.priority, desc(smsProviders.createdAt));
  return rows.map((row) => {
    const { secretLength, ...provider } = row;
    return { ...provider, secretConfigured: secretLength.length > 0 };
  });
}

/**
 * 按 ID 读取供应商详情。
 *
 * @param id - 供应商 ID
 * @returns DTO；不存在返回 null
 */
export async function getSmsProvider(id: string): Promise<SmsProviderDTO | null> {
  const [row] = await db
    .select({ ...providerProjection, secretLength: smsProviders.secretEncrypted })
    .from(smsProviders)
    .where(eq(smsProviders.id, id))
    .limit(1);
  if (!row) return null;
  const { secretLength, ...provider } = row;
  return { ...provider, secretConfigured: secretLength.length > 0 };
}

/** 发送连接投影（含密文列，仅在解密路径使用） */
const connectionProjection = {
  id: smsProviders.id,
  code: smsProviders.code,
  endpoint: smsProviders.endpoint,
  method: smsProviders.method,
  accessKeyId: smsProviders.accessKeyId,
  secretEncrypted: smsProviders.secretEncrypted,
  signName: smsProviders.signName,
  templateCode: smsProviders.templateCode,
  scenario: smsProviders.scenario,
};

/** 投影行 → 发送连接（解密失败统一映射为稳定错误码） */
async function toConnection(
  row: Omit<SmsProviderConnection, "accessKeySecret"> & { secretEncrypted: string },
): Promise<SmsProviderConnection> {
  const { secretEncrypted, ...connection } = row;
  try {
    return {
      ...connection,
      accessKeySecret: await decryptSmsSecret(secretEncrypted, smsSecretContext(row.id)),
    };
  } catch {
    throw new SmsDeliveryError("SMS_CREDENTIAL_DECRYPT_FAILED");
  }
}

/**
 * 读取唯一生效通道并解密密钥。
 *
 * @returns 发送连接；无生效通道返回 null
 * @throws SmsDeliveryError 密文不可解密（SMS_CREDENTIAL_DECRYPT_FAILED）
 */
export async function getEnabledSmsProvider(): Promise<SmsProviderConnection | null> {
  const [row] = await db
    .select(connectionProjection)
    .from(smsProviders)
    .where(eq(smsProviders.enabled, true))
    .limit(1);
  return row ? toConnection(row) : null;
}

/**
 * 按 ID 读取发送连接（管理端测试发送；不要求该通道已启用）。
 *
 * @param id - 供应商 ID
 * @returns 发送连接；不存在返回 null
 * @throws SmsDeliveryError 密文不可解密（SMS_CREDENTIAL_DECRYPT_FAILED）
 */
export async function getSmsProviderConnection(id: string): Promise<SmsProviderConnection | null> {
  const [row] = await db
    .select(connectionProjection)
    .from(smsProviders)
    .where(eq(smsProviders.id, id))
    .limit(1);
  return row ? toConnection(row) : null;
}

/**
 * 新建供应商（默认不启用）。
 *
 * @param input - 写入入参（secret 必填）
 * @returns 新建的 DTO
 * @throws Error 缺少密钥（SECRET_REQUIRED）
 */
export async function createSmsProvider(input: SmsProviderWriteInput): Promise<SmsProviderDTO> {
  if (!input.secret) throw new Error("SECRET_REQUIRED");
  const id = nanoid(21);
  const secretEncrypted = await encryptSmsSecret(input.secret, smsSecretContext(id));
  const [row] = await db
    .insert(smsProviders)
    .values({
      id,
      code: "aliyun",
      name: input.name,
      enabled: false,
      endpoint: input.endpoint ?? SMS_DEFAULT_ENDPOINT,
      method: input.method ?? "POST",
      authType: "access_key",
      accessKeyId: input.accessKeyId,
      secretEncrypted,
      signName: input.signName,
      templateCode: input.templateCode,
      scenario: input.scenario,
      priority: input.priority ?? 100,
    })
    .returning({ ...providerProjection, secretLength: smsProviders.secretEncrypted });
  if (!row) throw new Error("SMS_PROVIDER_NOT_FOUND");
  const { secretLength, ...provider } = row;
  return { ...provider, secretConfigured: secretLength.length > 0 };
}

/**
 * 更新供应商；`secret` 缺省时保留现有密文（管理端「留空保持」语义）。
 *
 * @param id - 供应商 ID
 * @param input - 写入入参
 * @returns 更新后的 DTO
 * @throws Error 记录不存在（SMS_PROVIDER_NOT_FOUND）
 */
export async function updateSmsProvider(
  id: string,
  input: SmsProviderWriteInput,
): Promise<SmsProviderDTO> {
  const updates: Record<string, unknown> = {
    name: input.name,
    accessKeyId: input.accessKeyId,
    signName: input.signName,
    templateCode: input.templateCode,
    scenario: input.scenario,
    updatedAt: new Date(),
  };
  if (input.endpoint !== undefined) updates.endpoint = input.endpoint;
  if (input.method !== undefined) updates.method = input.method;
  if (input.priority !== undefined) updates.priority = input.priority;
  if (input.secret)
    updates.secretEncrypted = await encryptSmsSecret(input.secret, smsSecretContext(id));
  const [row] = await db
    .update(smsProviders)
    .set(updates)
    .where(eq(smsProviders.id, id))
    .returning({ ...providerProjection, secretLength: smsProviders.secretEncrypted });
  if (!row) throw new Error("SMS_PROVIDER_NOT_FOUND");
  const { secretLength, ...provider } = row;
  return { ...provider, secretConfigured: secretLength.length > 0 };
}

/**
 * 原子切换唯一生效通道（null 表示全部停用）。
 *
 * @param id - 目标供应商 ID；null 停用全部
 * @returns 生效的 DTO；停用时返回 null
 * @throws Error 记录不存在（SMS_PROVIDER_NOT_FOUND）
 */
export async function setActiveSmsProvider(id: string | null): Promise<SmsProviderDTO | null> {
  return db.transaction(async (tx) => {
    await tx
      .update(smsProviders)
      .set({ enabled: false, updatedAt: new Date() })
      .where(eq(smsProviders.enabled, true));
    if (id === null) return null;
    const [row] = await tx
      .update(smsProviders)
      .set({ enabled: true, updatedAt: new Date() })
      .where(eq(smsProviders.id, id))
      .returning({ ...providerProjection, secretLength: smsProviders.secretEncrypted });
    if (!row) throw new Error("SMS_PROVIDER_NOT_FOUND");
    const { secretLength, ...provider } = row;
    return { ...provider, secretConfigured: secretLength.length > 0 };
  });
}

/**
 * 删除供应商配置（仅允许删除已停用的通道）。
 *
 * @param id - 供应商 ID
 * @throws Error 记录不存在（SMS_PROVIDER_NOT_FOUND）
 * @throws Error 生效中的通道不允许删除（CONFLICT）；须先切换/停用
 */
export async function deleteSmsProvider(id: string): Promise<void> {
  const [provider] = await db
    .select({ enabled: smsProviders.enabled })
    .from(smsProviders)
    .where(eq(smsProviders.id, id))
    .limit(1);
  if (!provider) throw new Error("SMS_PROVIDER_NOT_FOUND");
  if (provider.enabled) throw new Error("CONFLICT");
  await db.delete(smsProviders).where(eq(smsProviders.id, id));
}
