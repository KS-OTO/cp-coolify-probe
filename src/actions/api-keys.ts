/**
 * API Key Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/api-keys.ts：鉴权（authMiddleware）、
 * 登录守卫（requireAuthMiddleware）、权限（requirePermission）、契约校验、
 * 审计（auditWriteMiddleware）全部由 procedure 中间件链接管，本文件只做：
 *
 * - 入参透传（list / create / revoke）
 * - ORPCError → ActionResult 错误码映射
 * - UI 形状映射（adminListApiKeys 组合壳：契约无分页数组 → 页面 { items, total }）
 *
 * 错误映射表：UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / BAD_REQUEST /
 * RATE_LIMITED 原样透传，其余 ORPCError 归一 INTERNAL_ERROR。
 *
 * 例外：adminRevokeApiKey / adminDeleteApiKey 为 keep-internal（W13-b 盘点结论），
 * 保留 DAL 直调 + requireAdmin + recordAudit 现状，W13-c 不迁移。
 *
 * 用户自助：
 * - listApiKeys：我的 Key 列表
 * - createApiKeyAction：创建 Key（明文仅返回一次）
 * - revokeApiKeyAction：吊销 Key（本人）
 *
 * 管理员（A06）：
 * - adminListApiKeys：全平台 Key 列表（含用户名/邮箱）
 * - adminRevokeApiKey：吊销任意用户 Key（审计 REVOKE，keep-internal）
 * - adminDeleteApiKey：物理删除**已吊销**的 Key（#135；审计 DELETE，keep-internal）
 * - adminRenewApiKey：续期 active Key 一年（#136；审计 RENEW，keep-internal）
 */
"use server";

import { deleteRevokedApiKey, renewApiKeyExpiry, revokeApiKey } from "@/data/api-keys";
import { serverClient } from "@/lib/api/orpc.server";
import { recordAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/guards";
import { contractInput } from "@/lib/contract/input";
import { ApiKeyIdSchema } from "@/schemas/auth";

import { toActionResult, type ActionResult } from "./action-result";

/** API Key DTO（返回给客户端，不含 keyHash/明文；与契约 apiKeySchema 对齐） */
export interface ApiKeyDTO {
  id: string;
  name: string;
  prefix: string;
  status: "active" | "revoked";
  /** 创建来源（#137：manual=面板会话操作，api=REST 端点自助创建） */
  createdVia: "manual" | "api";
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

/**
 * 获取当前用户的 API Key 列表（薄壳：serverClient.apiKeys.list，入参透传）。
 *
 * 登录/禁用校验与 DTO 投影（无 keyHash/明文）均由 procedure 接管；排序
 * （sortBy/sortDirection，缺省创建时间倒序）经契约白名单校验后由 DAL 执行。
 *
 * @param input - 排序入参（可选；缺省 createdAt desc）
 * @returns 操作结果（含 Key 列表）
 */
export async function listApiKeys(input?: unknown): Promise<ActionResult<ApiKeyDTO[]>> {
  try {
    const data = await serverClient.apiKeys.list(input ?? {});
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 创建 API Key（薄壳：serverClient.apiKeys.create，入参透传；明文仅返回一次）。
 *
 * 契约校验（名称 1-50 字符、过期日期格式）由 procedure 接管，无效入参映射
 * BAD_REQUEST（v2 语义，替代旧 VALIDATION_ERROR）。
 *
 * @param input - 名称（可选过期时间，ISO 日期）
 * @returns 操作结果（含明文 Key）
 */
export async function createApiKeyAction(
  input: unknown,
): Promise<ActionResult<{ key: ApiKeyDTO; plaintext: string }>> {
  try {
    // 入参透传（契约 apiKeyCreateInputSchema 校验接管）
    const data = await serverClient.apiKeys.create(
      contractInput<Parameters<typeof serverClient.apiKeys.create>[0]>(input),
    );
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 吊销 API Key（薄壳：serverClient.apiKeys.revoke）。
 *
 * 本人/权限双路径（有 api-keys.revoke 权限点可代吊销）、越权 404 模糊与
 * 审计均由 procedure 接管。
 *
 * @param input - Key id
 * @returns 操作结果
 */
export async function revokeApiKeyAction(input: unknown): Promise<ActionResult> {
  try {
    const { id } = contractInput<{ id: string }>(input ?? {});
    const data = await serverClient.apiKeys.revoke({ id });
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "吊销失败");
  }
}

/** Admin 全平台 API Key DTO（归属信息完整，不含 keyHash/明文；对齐管理台表格列） */
export interface AdminApiKeyDTO {
  id: string;
  /** 归属类型：default=用户级；organization=组织级 */
  configId: "default" | "organization";
  /** 归属引用 ID（default=用户 ID；organization=组织 ID） */
  referenceId: string;
  /** 官方 metadata.createdBy（可空） */
  createdBy: string | null;
  /** 组织 ID（仅 organization） */
  organizationId: string | null;
  /** 组织名称（组织缺失为 null） */
  organizationName: string | null;
  /** 归属人（default=所有者；organization=签发人；缺失为 null） */
  owner: { id: string; name: string; email: string | null } | null;
  name: string;
  prefix: string;
  status: "active" | "revoked";
  /** 创建来源（#137：manual=面板会话操作，api=REST 端点自助创建） */
  createdVia: "manual" | "api";
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

/** 管理台搜索/分页入参（分页与搜索均由契约端点执行） */
export interface AdminApiKeyListInput {
  page?: number;
  pageSize?: number;
  search?: string;
}

/** 管理台分页默认值（与契约 `adminApiKeyPageInputSchema` 默认一致） */
const ADMIN_PAGE_SIZE = 20;
/** 管理台分页上限（与契约 schema 一致） */
const ADMIN_PAGE_SIZE_MAX = 100;
/** 搜索词长度上限（与契约 schema 一致） */
const ADMIN_SEARCH_MAX = 100;

/**
 * 管理台列表入参归一（非法/越界值收敛到契约允许范围，不抛错）。
 *
 * @param input - 页面传入的分页/搜索参数
 * @returns 归一后的页码、页大小与搜索词（缺省 null＝不过滤）
 */
function normalizeAdminListInput(input: unknown): {
  page: number;
  pageSize: number;
  search: string | null;
} {
  const raw = (input ?? {}) as Partial<Record<keyof AdminApiKeyListInput, unknown>>;
  const page = Number(raw.page);
  const pageSize = Number(raw.pageSize);
  const search = typeof raw.search === "string" ? raw.search.trim().slice(0, ADMIN_SEARCH_MAX) : "";
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    pageSize:
      Number.isInteger(pageSize) && pageSize > 0
        ? Math.min(pageSize, ADMIN_PAGE_SIZE_MAX)
        : ADMIN_PAGE_SIZE,
    search: search.length > 0 ? search : null,
  };
}

/**
 * 管理员获取全平台 API Key 分页列表（薄壳：serverClient.apiKeys.adminList）。
 *
 * 搜索、排序、分页与总数全部由契约端点执行（DAL 扫描窗口 500 行/表，超出时
 * `capped=true`），本壳只做入参归一与错误映射。归属信息（组织名、创建人、
 * 所有者）由 procedure + DAL 一次性补齐；权限（api-keys.view）由 procedure 接管。
 *
 * @param input - 分页/搜索参数（page/pageSize/search，非法值收敛契约默认）
 * @returns 操作结果（含分页数据与截断标记）
 */
export async function adminListApiKeys(
  input: unknown,
): Promise<ActionResult<{ items: AdminApiKeyDTO[]; total: number; capped: boolean }>> {
  try {
    const query = normalizeAdminListInput(input);
    const page = await serverClient.apiKeys.adminList(
      query.search === null
        ? { page: query.page, pageSize: query.pageSize }
        : { page: query.page, pageSize: query.pageSize, search: query.search },
    );
    return { ok: true, data: page };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员吊销任意用户 API Key（二次确认由页面负责，此处审计 REVOKE）。
 *
 * keep-internal（W13-b 盘点结论，W13-c 不迁移）：无独立 REST 面对应此管理台
 * 操作入口，保留 DAL 直调 + requireAdmin + recordAudit 现状。
 *
 * @param input - Key id
 * @returns 操作结果
 */
export async function adminRevokeApiKey(input: unknown): Promise<ActionResult> {
  const authError = await requireAdmin();
  if (authError) return authError;

  const parsed = ApiKeyIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "输入参数无效" } };
  }

  try {
    const revoked = await revokeApiKey(parsed.data.id);
    if (!revoked) {
      return { ok: false, error: { code: "NOT_FOUND", message: "API Key 不存在或已吊销" } };
    }
    await recordAudit("apikey.revoke", "apikey", parsed.data.id, `吊销 API Key ${parsed.data.id}`);
    return { ok: true };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "吊销失败" } };
  }
}

/**
 * 管理员物理删除已吊销的 API Key（#135）。
 *
 * 红线：只删失效凭据。DAL `deleteRevokedApiKey` 对插件表要求 `enabled=false`、
 * 对 legacy 表要求 `status='revoked'`，active Key 直接返回 false —— 想删除必须先吊销，
 * 保留「显式失效」这一可审计语义。
 *
 * @param input - Key id
 * @returns 操作结果（不存在 / 未吊销 → NOT_FOUND）
 */
export async function adminDeleteApiKey(input: unknown): Promise<ActionResult> {
  const authError = await requireAdmin();
  if (authError) return authError;

  const parsed = ApiKeyIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "输入参数无效" } };
  }

  try {
    const deleted = await deleteRevokedApiKey(parsed.data.id);
    if (!deleted) {
      return { ok: false, error: { code: "NOT_FOUND", message: "API Key 不存在或未吊销" } };
    }
    await recordAudit(
      "apikey.delete",
      "apikey",
      parsed.data.id,
      `删除已吊销 API Key ${parsed.data.id}`,
    );
    return { ok: true };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "删除失败" } };
  }
}

/**
 * 管理员续期 API Key（#136）：把 active Key 的过期时间重置为「现在 + 一年」。
 *
 * 只续期启用中的 Key——已吊销/已过期的凭据不可被续期复活，需重新签发；
 * DAL 对非 active 行返回 false，本层归一为 NOT_FOUND 以免暴露状态机细节。
 *
 * @param input - Key id
 * @returns 操作结果（不存在 / 非 active → NOT_FOUND）
 */
export async function adminRenewApiKey(input: unknown): Promise<ActionResult> {
  const authError = await requireAdmin();
  if (authError) return authError;

  const parsed = ApiKeyIdSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "输入参数无效" } };
  }

  try {
    const renewed = await renewApiKeyExpiry(parsed.data.id);
    if (!renewed) {
      return { ok: false, error: { code: "NOT_FOUND", message: "API Key 不存在或未启用" } };
    }
    await recordAudit("apikey.renew", "apikey", parsed.data.id, `续期 API Key ${parsed.data.id}`);
    return { ok: true };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "续期失败" } };
  }
}
