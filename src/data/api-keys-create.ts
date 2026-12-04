/**
 * API Key 创建通道（官方 api-key 插件唯一签发入口；Phase 7 configId 收敛）。
 *
 * 安全红线（契约 §5.8 / §11 红线 1）：DB 仅存哈希 + 前缀，完整 Key 只在创建时
 * 明文返回一次；本模块不读列表、不吊销，只负责签发与 metadata/expiresAt 口径。
 *
 * 生命周期口径：
 * - 未传 `expiresAt` → 不下发 `expiresIn`，由插件 `defaultExpiresIn` 落 90 天；
 * - `expiresAt: Date` → 按秒下发（插件档位校验 90~365 天）；
 * - `expiresAt: null` → 显式永不过期：插件创建端点无法表达「永不」（空值即回落默认）、
 *   因此创建成功后清空 `apikey.expires_at`（唯一显式入口）。
 *
 * @remarks 本模块与 `./api-keys` 为「创建 / 读-吊销」拆分（≤500 行门）；类型面用
 * `import type` 回到 `./api-keys`，运行期只依赖 mappers 与 DB，无循环。
 */
import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { apikey, type ApiKeyRecord } from "@/db/schema/api-key";

import type { CreateApiKeyInput, CreateApiKeyResult } from "./api-keys";
import {
  API_KEY_ORGANIZATION_CONFIG_ID,
  API_KEY_USER_CONFIG_ID,
  pluginToDTO,
} from "./api-keys-mappers";

/** 创建失败分类（procedure 据此映射 4xx/5xx，避免插件原始错误语义漂移） */
export type ApiKeyCreateErrorCode = "INVALID_INPUT" | "FORBIDDEN" | "UNAVAILABLE" | "FAILED";

/** 创建 API Key 失败（稳定分类 + 模糊消息） */
export class ApiKeyCreateError extends Error {
  public readonly code: ApiKeyCreateErrorCode;

  constructor(code: ApiKeyCreateErrorCode, message: string) {
    super(message);
    this.name = "ApiKeyCreateError";
    this.code = code;
  }
}

/** 插件异常 → 创建失败分类（组织成员/权限拒绝归 403，其余归 500） */
function toCreateError(error: unknown): ApiKeyCreateError {
  if (error instanceof ApiKeyCreateError) return error;
  // 保留插件原始异常用于排障（不向客户端透出）
  console.error("[api-keys:create] 官方 createApiKey 失败:", error);
  const message = error instanceof Error ? error.message : String(error);
  // 插件名称约束 1~32：映射为 400，不能以 500 掩盖用户输入问题
  if (/INVALID_NAME_LENGTH|name length/i.test(message)) {
    return new ApiKeyCreateError("INVALID_INPUT", "名称长度需在 1~32 个字符之间");
  }
  if (/member|permission|forbidden|not_member|insufficient/i.test(message)) {
    return new ApiKeyCreateError("FORBIDDEN", "无权在该组织签发 API Key");
  }
  return new ApiKeyCreateError("FAILED", "API Key 创建失败");
}

/** 插件 create 端点响应行（含一次性明文 key） */
type CreatedKeyRow = ApiKeyRecord & { key: string; metadata?: unknown };

/** 组装插件 create 入参（expiresIn 仅在显式日期时下发，否则由 defaultExpiresIn 生效） */
function buildCreateBody(input: CreateApiKeyInput, configId: string): Record<string, unknown> {
  const expiresIn =
    input.expiresAt instanceof Date
      ? Math.max(1, Math.floor((input.expiresAt.getTime() - Date.now()) / 1000))
      : undefined;
  return {
    userId: input.userId,
    configId,
    name: input.name,
    ...(expiresIn ? { expiresIn } : {}),
    metadata: { createdBy: input.userId, createdVia: input.createdVia },
    ...(configId === API_KEY_ORGANIZATION_CONFIG_ID
      ? { organizationId: input.organizationId }
      : {}),
  };
}

/** 调用官方 createApiKey（异常统一分类） */
async function callCreateEndpoint(body: Record<string, unknown>): Promise<CreatedKeyRow> {
  // 延迟装载：`@/lib/auth` → config → plugins 的循环依赖（同 api-key-server-plugin 说明）
  const { auth } = await import("@/lib/auth");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- better-auth 插件的 createApiKey 端点未导出类型，官方 API 面收窄
  const create = auth.api as unknown as {
    createApiKey?: (args: { body: Record<string, unknown> }) => Promise<CreatedKeyRow | null>;
  };
  if (!create.createApiKey) {
    throw new ApiKeyCreateError("UNAVAILABLE", "api-key 插件 createApiKey 端点不可用");
  }
  const row = await create.createApiKey({ body }).catch((error: unknown) => {
    throw toCreateError(error);
  });
  if (!row?.id || typeof row.key !== "string") {
    throw new ApiKeyCreateError("FAILED", "apikey 插入失败");
  }
  return row;
}

/**
 * 显式永不过期：插件 create 无法表达「永不」，创建成功后清空过期时间（唯一显式入口）。
 *
 * @param row - 刚创建的插件行
 * @returns DTO 使用 `expiresAt=null` 的副本
 */
async function applyNeverExpiring(row: CreatedKeyRow) {
  await db.update(apikey).set({ expiresAt: null }).where(eq(apikey.id, row.id));
  return pluginToDTO({ ...row, expiresAt: null });
}

/**
 * 创建 API Key（官方插件签发；明文仅返回一次）。
 *
 * 走服务端 `auth.api.createApiKey`（无请求上下文 → 允许 server-only 字段）：插件负责
 * 生成明文、写摘要、落 `permissions`（创建者子集）与 `rateLimit*`（per-Key 限流），
 * 本层只补 `metadata`（签发人 + 来源）用于组织归属解析与管理台展示。
 *
 * `configId` 透传（`default` 用户级 / `organization` 组织级）；组织级必须带
 * `organizationId`，插件据此校验调用者组织成员身份与 `apiKey:create` 权限。
 *
 * @param input - 创建入参
 * @returns 记录与明文 Key
 * @throws ApiKeyCreateError 端点缺失 / 组织 Key 缺少 organizationId / 插件拒绝 / 未返回行
 */
export async function createApiKey(input: CreateApiKeyInput): Promise<CreateApiKeyResult> {
  const configId = input.configId ?? API_KEY_USER_CONFIG_ID;
  if (configId === API_KEY_ORGANIZATION_CONFIG_ID) {
    // 冻结：租户作用域 API 面落地前不签发组织 Key（第三轮架构裁决）。
    throw new ApiKeyCreateError("FORBIDDEN", "组织 API Key 已暂停发放");
  }
  const row = await callCreateEndpoint(buildCreateBody(input, configId));
  const key = input.expiresAt === null ? await applyNeverExpiring(row) : pluginToDTO(row);
  return { key, plaintext: row.key };
}
