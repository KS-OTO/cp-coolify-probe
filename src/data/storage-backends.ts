/**
 * 对象存储后端 DAL（issue #179）：后端 CRUD + 运行时配置解密。
 * @remarks
 * - 仅限服务端调用；公开 DTO 永不包含密钥明文（只回传 `secretConfigured`）
 * - 密文解密只发生在 `getStorageBackendConnection`（驱动构造路径）
 * - 任何写入后调用 `invalidateStorageConfigCache`，使 registry 立即重读
 * - scope 路由与总开关见 `src/data/storage-routing.ts`；权限检查在 Action 层
 */
import "server-only";
import { desc, eq } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";
import {
  storageBackends,
  storageScopeRoutes,
  type StorageAddressing,
  type StorageBackendRow,
  type StorageProvider,
  type StorageTestStatus,
} from "@/db/schema/storage-backends";
import {
  invalidateStorageConfigCache,
  type StorageBackendRuntimeConfig,
} from "@/lib/storage/config";
import {
  assertPublicBaseNotClientEndpoint,
  isStorageAddressing,
  isStorageProvider,
  normalizeStorageBucket,
  normalizeStorageEndpoint,
  normalizeStorageRegion,
  resolveBackendEndpoint,
} from "@/lib/storage/provider-presets";
import {
  decryptStorageSecret,
  encryptStorageSecret,
  storageSecretContext,
} from "@/lib/storage/secret";
import { nonEmpty } from "@/lib/text";

/** 管理端可见的后端 DTO（无密钥） */
export interface StorageBackendDTO {
  id: string;
  name: string;
  provider: StorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  publicBaseUrl: string | null;
  addressing: StorageAddressing;
  enabled: boolean;
  /** 是否允许对象级公开读（public scope 依赖） */
  publicRead: boolean;
  lastTestStatus: StorageTestStatus | null;
  lastTestMessage: string | null;
  lastTestedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** 密钥是否已配置（明文永不回传） */
  secretConfigured: boolean;
}

/** 新建/更新入参（secret 缺省表示保留现有密文） */
export interface StorageBackendWriteInput {
  /** 缺省 = 新建（nanoid）；提供则更新既有记录 */
  id?: string;
  name: string;
  provider: StorageProvider;
  /** 标准 S3 兼容必填；预设平台忽略（按 bucket+region 推导） */
  endpoint?: string | null;
  region: string;
  bucket: string;
  accessKeyId: string;
  secret?: string;
  publicBaseUrl?: string | null;
  addressing?: StorageAddressing;
  enabled?: boolean;
  /** 是否允许对象级公开读（缺省保留既有值/新建为 false） */
  publicRead?: boolean;
}
/** 列表/详情投影（不选择密文，只额外选择密文长度）；col 显式列引用，规避形状重复 */
const col = <const K extends keyof typeof storageBackends>(key: K) => storageBackends[key];
const backendProjection = {
  id: col("id"),
  name: col("name"),
  provider: col("provider"),
  endpoint: col("endpoint"),
  region: col("region"),
  bucket: col("bucket"),
  accessKeyId: col("accessKeyId"),
  publicBaseUrl: col("publicBaseUrl"),
  addressing: col("addressing"),
  enabled: col("enabled"),
  publicRead: col("publicRead"),
  lastTestStatus: col("lastTestStatus"),
  lastTestMessage: col("lastTestMessage"),
  lastTestedAt: col("lastTestedAt"),
  createdAt: col("createdAt"),
  updatedAt: col("updatedAt"),
};

/** 投影行（含密文长度）→ DTO */
function toDto(
  row: Omit<StorageBackendRow, "secretEncrypted"> & { secretLength: string },
): StorageBackendDTO {
  const { secretLength, ...backend } = row;
  return { ...backend, secretConfigured: secretLength.length > 0 };
}

/**
 * 列出全部后端（最近创建优先）。
 *
 * @returns 无密钥 DTO 列表
 */
export async function listStorageBackends(): Promise<StorageBackendDTO[]> {
  const rows = await db
    .select({ ...backendProjection, secretLength: storageBackends.secretEncrypted })
    .from(storageBackends)
    .orderBy(desc(storageBackends.createdAt));
  return rows.map(toDto);
}

/**
 * 按 ID 读取后端详情。
 *
 * @param id - 后端 ID
 * @returns DTO；不存在返回 null
 */
export async function getStorageBackend(id: string): Promise<StorageBackendDTO | null> {
  const [row] = await db
    .select({ ...backendProjection, secretLength: storageBackends.secretEncrypted })
    .from(storageBackends)
    .where(eq(storageBackends.id, id))
    .limit(1);
  return row ? toDto(row) : null;
}

/**
 * 读取既有后端的更新基线（不含密文）。
 *
 * @param id - 后端 ID
 * @returns 更新基线；不存在返回 null
 */
async function findBackendBaseline(id: string): Promise<{
  publicBaseUrl: string | null;
  addressing: StorageAddressing;
  enabled: boolean;
  publicRead: boolean;
} | null> {
  const [row] = await db
    .select({
      publicBaseUrl: storageBackends.publicBaseUrl,
      addressing: storageBackends.addressing,
      enabled: storageBackends.enabled,
      publicRead: storageBackends.publicRead,
    })
    .from(storageBackends)
    .where(eq(storageBackends.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * 规范化展示名（1~100 字符）。
 *
 * @param name - 原始名称
 * @returns 去空白后的名称
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
function normalizeBackendName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 100) {
    throw new Error("STORAGE_CONFIG_INVALID：名称长度需为 1~100");
  }
  return trimmed;
}

/**
 * 解析寻址方式（入参 > 既有值 > auto）。
 *
 * @param input - 写入入参
 * @param baseline - 更新基线
 * @returns 合法寻址方式
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
function resolveAddressing(
  input: StorageBackendWriteInput,
  baseline: { addressing: StorageAddressing } | null,
): StorageAddressing {
  const addressing = input.addressing ?? baseline?.addressing ?? "auto";
  if (!isStorageAddressing(addressing)) {
    throw new Error("STORAGE_CONFIG_INVALID：未知 addressing");
  }
  return addressing;
}

/**
 * 解析公开基址（空串视为未配置）。
 *
 * @param input - 写入入参
 * @param baseline - 更新基线
 * @returns 规范化基址或 null
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
function resolvePublicBaseUrl(
  input: StorageBackendWriteInput,
  baseline: { publicBaseUrl: string | null } | null,
): string | null {
  const raw = input.publicBaseUrl ?? baseline?.publicBaseUrl ?? null;
  return raw?.trim() ? normalizeStorageEndpoint(raw) : null;
}

/**
 * 规范化 AccessKey ID（可回传管理端，非密钥）。
 *
 * @param value - 原始值
 * @returns 去空白后的 AccessKey ID
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
function normalizeAccessKeyId(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error("STORAGE_CONFIG_INVALID：accessKeyId 不能为空");
  return trimmed;
}

/** 规范化后的后端列值（不含密文） */
interface NormalizedBackendValues {
  name: string;
  provider: StorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  publicBaseUrl: string | null;
  addressing: StorageAddressing;
  enabled: boolean;
  publicRead: boolean;
}

/**
 * 规范化写入值（endpoint 推导 + 公开基址校验 + 名称/桶/区域校验）。
 *
 * @param input - 写入入参
 * @param baseline - 更新基线（新建为 null）
 * @returns 可落库的列值（不含密文）
 */
function normalizeWriteInput(
  input: StorageBackendWriteInput,
  baseline: {
    publicBaseUrl: string | null;
    addressing: StorageAddressing;
    enabled: boolean;
    publicRead: boolean;
  } | null,
): NormalizedBackendValues {
  if (!isStorageProvider(input.provider)) {
    throw new Error("STORAGE_CONFIG_INVALID：未知 provider");
  }
  const bucket = normalizeStorageBucket(input.bucket);
  const region = normalizeStorageRegion(input.region);
  const addressing = resolveAddressing(input, baseline);
  const publicBaseUrl = resolvePublicBaseUrl(input, baseline);
  assertPublicBaseNotClientEndpoint({
    provider: input.provider,
    bucket,
    region,
    endpoint: input.endpoint ?? null,
    publicBaseUrl,
    addressing,
  });
  return {
    name: normalizeBackendName(input.name),
    provider: input.provider,
    endpoint: resolveBackendEndpoint({
      provider: input.provider,
      bucket,
      region,
      endpoint: input.endpoint ?? null,
    }),
    region,
    bucket,
    accessKeyId: normalizeAccessKeyId(input.accessKeyId),
    publicBaseUrl,
    addressing,
    enabled: input.enabled ?? baseline?.enabled ?? true,
    publicRead: input.publicRead ?? baseline?.publicRead ?? false,
  };
}

/** DTO 投影行（含密文长度，不含密文） */
type BackendDtoRow = Omit<StorageBackendRow, "secretEncrypted"> & { secretLength: string };

/**
 * 插入后端记录。
 *
 * @param id - 后端 ID
 * @param values - 已规范化的列值
 * @param secret - 明文密钥
 * @returns 投影行
 * @throws Error 写入未返回记录
 */
async function insertBackend(
  id: string,
  values: NormalizedBackendValues,
  secret: string,
): Promise<BackendDtoRow> {
  const [row] = await db
    .insert(storageBackends)
    .values({
      id,
      ...values,
      secretEncrypted: await encryptStorageSecret(secret, storageSecretContext(id)),
    })
    .returning({ ...backendProjection, secretLength: storageBackends.secretEncrypted });
  if (!row) throw new Error("STORAGE_BACKEND_NOT_FOUND");
  return row;
}

/**
 * 更新后端记录（secret 缺省保留现有密文）。
 *
 * @param id - 后端 ID
 * @param values - 已规范化的列值
 * @param secret - 新明文密钥（可选）
 * @returns 投影行
 * @throws Error 记录不存在
 */
async function updateBackend(
  id: string,
  values: NormalizedBackendValues,
  secret?: string,
): Promise<BackendDtoRow> {
  const secretEncrypted = secret
    ? await encryptStorageSecret(secret, storageSecretContext(id))
    : undefined;
  const [row] = await db
    .update(storageBackends)
    .set({
      ...values,
      ...(secretEncrypted ? { secretEncrypted } : {}),
      // 配置变更后旧测试结论不再可信（endpoint/桶/密钥/寻址均可能变化）
      lastTestStatus: null,
      lastTestMessage: null,
      lastTestedAt: null,
      updatedAt: new Date(),
    })
    .where(eq(storageBackends.id, id))
    .returning({ ...backendProjection, secretLength: storageBackends.secretEncrypted });
  if (!row) throw new Error("STORAGE_BACKEND_NOT_FOUND");
  return row;
}

/**
 * 新建或更新后端（id 缺省新建；secret 缺省更新时保留现有密文）。
 *
 * @param input - 写入入参
 * @returns 写入后的 DTO
 * @throws Error 新建缺密钥（SECRET_REQUIRED）/ 更新目标不存在（STORAGE_BACKEND_NOT_FOUND）
 */
export async function upsertStorageBackend(
  input: StorageBackendWriteInput,
): Promise<StorageBackendDTO> {
  const id = nonEmpty(input.id?.trim(), nanoid(21));
  const baseline = input.id ? await findBackendBaseline(id) : null;
  if (input.id && !baseline) throw new Error("STORAGE_BACKEND_NOT_FOUND");

  const values = normalizeWriteInput(input, baseline);
  const row = baseline
    ? await updateBackend(id, values, input.secret)
    : await insertBackend(id, values, requireNewSecret(input.secret));

  invalidateStorageConfigCache();
  return toDto(row);
}

/**
 * 新建时必须提供密钥。
 *
 * @param secret - 入参密钥
 * @returns 非空密钥
 * @throws Error `SECRET_REQUIRED`
 */
function requireNewSecret(secret: string | undefined): string {
  if (!secret) throw new Error("SECRET_REQUIRED");
  return secret;
}

/**
 * 删除后端（被 scope 路由引用时拒绝）。
 *
 * @param id - 后端 ID
 * @throws Error 仍被路由引用（STORAGE_BACKEND_IN_USE）/ 不存在（STORAGE_BACKEND_NOT_FOUND）
 */
export async function deleteStorageBackend(id: string): Promise<void> {
  const [route] = await db
    .select({ scope: storageScopeRoutes.scope })
    .from(storageScopeRoutes)
    .where(eq(storageScopeRoutes.backendId, id))
    .limit(1);
  if (route) throw new Error("STORAGE_BACKEND_IN_USE");
  let row: { id: string } | undefined;
  try {
    [row] = await db
      .delete(storageBackends)
      .where(eq(storageBackends.id, id))
      .returning({ id: storageBackends.id });
  } catch (error) {
    // 并发插入路由触发 FK(23503)：映射为「仍在使用」而非通用内部错误
    const code =
      typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    if (code === "23503") {
      throw new Error("STORAGE_BACKEND_IN_USE", { cause: error });
    }
    throw error;
  }
  if (!row) throw new Error("STORAGE_BACKEND_NOT_FOUND");
  invalidateStorageConfigCache();
}

/**
 * 记录连通性测试结果（服务端能力；不发起网络请求）。
 *
 * @param id - 后端 ID
 * @param status - success / failure
 * @param message - 脱敏消息（不得包含密钥）
 * @throws Error 记录不存在（STORAGE_BACKEND_NOT_FOUND）
 */
export async function recordStorageBackendTestResult(
  id: string,
  status: StorageTestStatus,
  message: string | null,
): Promise<void> {
  const [row] = await db
    .update(storageBackends)
    .set({
      lastTestStatus: status,
      lastTestMessage: message?.slice(0, 500) ?? null,
      lastTestedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(storageBackends.id, id))
    .returning({ id: storageBackends.id });
  if (!row) throw new Error("STORAGE_BACKEND_NOT_FOUND");
  invalidateStorageConfigCache();
}

/**
 * 读取后端运行时配置并解密密钥（仅驱动构造路径）。
 *
 * @param id - 后端 ID
 * @returns 含明文密钥的运行时配置；不存在返回 null
 * @throws Error 密文不可解密（STORAGE_SECRET_DECRYPT_FAILED）/ endpoint 非法
 */
export async function getStorageBackendConnection(
  id: string,
): Promise<StorageBackendRuntimeConfig | null> {
  const [row] = await db
    .select({
      id: storageBackends.id,
      provider: storageBackends.provider,
      endpoint: storageBackends.endpoint,
      region: storageBackends.region,
      bucket: storageBackends.bucket,
      accessKeyId: storageBackends.accessKeyId,
      secretEncrypted: storageBackends.secretEncrypted,
      publicBaseUrl: storageBackends.publicBaseUrl,
      addressing: storageBackends.addressing,
      publicRead: storageBackends.publicRead,
    })
    .from(storageBackends)
    .where(eq(storageBackends.id, id))
    .limit(1);
  if (!row) return null;
  let secretAccessKey: string;
  try {
    secretAccessKey = await decryptStorageSecret(row.secretEncrypted, storageSecretContext(row.id));
  } catch {
    throw new Error(`STORAGE_SECRET_DECRYPT_FAILED：后端 ${row.id} 密钥不可解密`);
  }
  return {
    id: row.id,
    provider: row.provider,
    endpoint: resolveBackendEndpoint({
      provider: row.provider,
      endpoint: row.endpoint,
      bucket: row.bucket,
      region: row.region,
    }),
    region: row.region,
    bucket: row.bucket,
    accessKeyId: row.accessKeyId,
    secretAccessKey,
    publicBaseUrl: row.publicBaseUrl,
    addressing: row.addressing,
    publicRead: row.publicRead,
  };
}
