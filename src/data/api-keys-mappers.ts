import { recordOf } from "@/db/rows";
/**
 * API Key DTO 映射（纯函数；自 api-keys.ts 拆分，≤500 行门）。
 *
 * 安全口径：keyHash 与明文永不出 DTO；metadata 归一兼容 JSON 字符串与已解析对象。
 */
import type { ApiKeyRecord } from "@/db/schema/api-key";
import type { ApiKey } from "@/db/schema/api-keys";

import type { ApiKeyDTO } from "./api-keys";

/** 插件配置 ID：用户级（默认） */
export const API_KEY_USER_CONFIG_ID = "default";

/** 插件配置 ID：组织级（`referenceId` 为 orgId，`metadata.createdBy` 记签发人） */
export const API_KEY_ORGANIZATION_CONFIG_ID = "organization";

/** legacy 行 → 统一 DTO（keyHash / 明文永不出入参外） */
export function toDTO(row: ApiKey): ApiKeyDTO {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    status: row.status,
    createdVia: row.createdVia,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    revokedAt: row.revokedAt,
  };
}

/**
 * 插件行 → DTO 映射（管理台/本人列表统一形状；keyHash 与明文不出 DTO）。
 *
 * @param row - `apikey` 行
 * @returns 统一 DTO
 */
export function pluginToDTO(row: ApiKeyRecord): ApiKeyDTO {
  const metadata = parseMetadata(row.metadata);
  return {
    id: row.id,
    name: row.name ?? row.start ?? row.prefix ?? row.id,
    prefix: row.start ?? row.prefix ?? "",
    status: row.enabled ? "active" : "revoked",
    createdVia: metadata.createdVia === "api" ? "api" : "manual",
    lastUsedAt: row.lastRequest,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    revokedAt: row.enabled ? null : row.updatedAt,
  };
}

/**
 * 读 `apikey.metadata` 中的签发人（列为 JSON 字符串；端点响应已解析为对象）。
 * @param metadata - 列原值
 * @returns createdBy 或 null
 */
export function readApiKeyCreatedBy(metadata: unknown): string | null {
  const parsed = parseMetadata(metadata);
  const value = parsed.createdBy;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * metadata 归一（DAL 行为 JSON 字符串；官方端点响应已解析为对象）。
 * @param metadata - 列原值或端点响应值
 * @returns 对象形态；非法/缺失回落空对象
 */
function parseMetadata(metadata: unknown): Record<string, unknown> {
  if (!metadata) return {};
  if (typeof metadata === "object" && !Array.isArray(metadata)) {
    return recordOf(metadata) ?? {};
  }
  if (typeof metadata !== "string") return {};
  try {
    return recordOf(JSON.parse(metadata)) ?? {};
  } catch {
    return {};
  }
}
