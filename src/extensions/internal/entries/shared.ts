/**
 * 条目域共享件（P2-02）：DTO 映射、分页锚、频控、错误映射与输入解析。
 *
 * 生成这些内容的规格真源：APP `03_防护方案与策略对象.md` API-19~API-22 与 `§1.3/§1.4`。
 */
import { ORPCError } from "@orpc/server";

import { resolveEntitlementTier } from "@/data/billing";
import {
  EntryDomainError,
  countQuotaUsage,
  type EntryConflict,
  type EntryKind,
  type EntryRecord,
  type QuotaUsage,
} from "@/data/entries";
import { IdempotencyDomainError } from "@/data/idempotency";
import { readPolicy } from "@/data/policies";
import { ENTRY_ERROR_CODES } from "@/extensions/internal/entries/contracts";
import { type AppWriteErrorCodes, invalidField } from "@/extensions/internal/shared/app-write";
import { ruleQuotaLimit } from "@/lib/contract/entitlements";
import { normalizePattern } from "@/lib/contract/entry-pattern";
import { createSlidingWindowLimiter } from "@/lib/contract/rate-limit";
import { tryDecodeCursor, encodeCursor as encodeCursorToken } from "@/lib/cursor";

/** 读接口频控额度（APP API-19：60 次/分钟/账号） */
export const READ_LIMIT_MAX = 60;
/** 写接口频控额度（APP API-20~22：30 次/分钟/账号） */
export const WRITE_LIMIT_MAX = 30;
/** 频控窗口 */
export const WINDOW_MS = 60_000;
/** 列表默认页长 */
export const DEFAULT_PAGE_SIZE = 50;

/** 读频控桶 */
export const READ_LIMIT = createSlidingWindowLimiter({
  limit: READ_LIMIT_MAX,
  windowMs: WINDOW_MS,
});
/** 写频控桶 */
export const WRITE_LIMIT = createSlidingWindowLimiter({
  limit: WRITE_LIMIT_MAX,
  windowMs: WINDOW_MS,
});

/** 幂等作用域端点标识 */
export const CREATE_ENDPOINT = "POST /api/v1/policies/{policyId}/entries";
export const UPDATE_ENDPOINT = "PATCH /api/v1/policies/{policyId}/entries/{entryId}";
export const DELETE_ENDPOINT = "DELETE /api/v1/policies/{policyId}/entries/{entryId}";

/** 条目域错误码集合（公共写骨架使用） */
export const WRITE_CODES: AppWriteErrorCodes = {
  notAuthenticated: ENTRY_ERROR_CODES.notAuthenticated,
  forbidden: ENTRY_ERROR_CODES.forbidden,
  invalidField: ENTRY_ERROR_CODES.invalid,
  replay: ENTRY_ERROR_CODES.replay,
  rateLimited: ENTRY_ERROR_CODES.rateLimited,
};

/** 清空频控桶（仅测试） */
export function resetEntryRateLimits(): void {
  READ_LIMIT.reset();
  WRITE_LIMIT.reset();
}

/** 对外条目形状 */
export interface EntryDto {
  entryId: string;
  kind: EntryKind;
  entryType: "domain" | "wildcard" | "regex" | "adblock";
  pattern: string;
  normalizedPattern: string;
  origin: "user" | "source";
  sourceId: string | null;
  enabled: boolean;
  readOnly: boolean;
  note: string | null;
  category: string | null;
  ruleClass: "user_black" | "user_white" | "community" | "official";
  createdAt: string;
  updatedAt: string;
}

/** 额度格 */
export interface QuotaCell {
  used: number;
  quota: number;
}

/** 五类额度明细 */
export interface QuotaBreakdown {
  blacklist: QuotaCell;
  whitelist: QuotaCell;
  community: QuotaCell;
  official: QuotaCell;
  total: QuotaCell;
}

/** 账号级额度摘要（`used`/`limit`，与明细格的 `quota` 不同名） */
export interface QuotaSummary {
  used: number;
  limit: number;
}

/** 编译结果（`validateOnly` 未落库时仍回 `ok`，仅不落库） */
export interface CompileResult {
  status: "ok" | "rejected";
  reason: string | null;
}

/** 新建响应体（`replayed` 由调用方叠加） */
export interface EntryCreatedBody {
  entry: EntryDto;
  compile: CompileResult;
  quota: QuotaSummary;
  quotaBreakdown: QuotaBreakdown;
  dedupedCount: number;
}

/** 修改响应体 */
export interface EntryUpdatedBody {
  entry: EntryDto;
  quota: QuotaSummary;
  quotaBreakdown: QuotaBreakdown;
}

/** 删除响应体 */
export interface EntryDeletedBody {
  status: "ok";
  quota: QuotaSummary;
  quotaBreakdown: QuotaBreakdown;
  tombstoneUntil: string;
}

/**
 * 行 → 对外形状（`pattern` 回显原始输入，`normalizedPattern` 为去重值）。
 *
 * @param record - 条目读模型
 * @returns 对外形状
 */
export function toDto(record: EntryRecord): EntryDto {
  let ruleClass: EntryDto["ruleClass"];
  if (record.origin === "source") {
    ruleClass = record.sourceId === null ? "official" : "community";
  } else {
    ruleClass = record.kind === "whitelist" ? "user_white" : "user_black";
  }
  return {
    entryId: record.entryId,
    kind: record.kind,
    entryType: record.entryType,
    pattern: record.rawPattern,
    normalizedPattern: record.pattern,
    origin: record.origin,
    sourceId: record.sourceId,
    enabled: record.enabled,
    readOnly: record.origin === "source",
    note: record.note,
    category: record.category,
    ruleClass,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * 组装五类明细（社区/官方源未接入，恒 0）。
 *
 * @param usage - 账号用量
 * @param quota - 账号额度
 * @returns 五类明细
 */
export function toBreakdown(usage: QuotaUsage, quota: number): QuotaBreakdown {
  const zero: QuotaCell = { used: 0, quota: 0 };
  return {
    blacklist: { used: usage.blacklist, quota },
    whitelist: { used: usage.whitelist, quota },
    community: zero,
    official: zero,
    total: { used: usage.total, quota },
  };
}

/**
 * 分页锚编码（`{u,i}` 载荷 → AES-256-GCM 不透明串，契约 C-05）。
 *
 * @param record - 当前页最后一条
 * @returns 锚字符串
 */
export function encodeCursor(record: EntryRecord): string {
  return encodeCursorToken({ v: 1, u: record.updatedAt.toISOString(), i: record.entryId });
}

/**
 * 分页锚解码（非法锚回退首屏，APP API-19 边界）。
 *
 * @param raw - 锚字符串
 * @returns 锚或 `undefined`
 */
export function decodeCursor(
  raw: string | undefined,
): { updatedAt: Date; entryId: string } | undefined {
  const payload = tryDecodeCursor(raw);
  if (payload === null) return undefined;
  const { u, i } = payload;
  if (typeof u !== "string" || typeof i !== "string") return undefined;
  const updatedAt = new Date(u);
  if (Number.isNaN(updatedAt.getTime())) return undefined;
  return { updatedAt, entryId: i };
}

/**
 * `custom` 是 `blacklist` 别名（APP API-19 `kind` 语义）。
 *
 * @param kind - 端侧传入的类别
 * @returns 库内类别或 `undefined`（不过滤）
 */
export function toKindFilter(kind: string | undefined): EntryKind | undefined {
  if (kind === "blacklist" || kind === "custom") return "blacklist";
  if (kind === "whitelist") return "whitelist";
  return undefined;
}

/**
 * 校验方案归属（不存在与跨账号同响应 403 `EC-29`）。
 *
 * @param policyId - 方案标识
 * @param accountId - 账号标识
 */
export async function requireOwnedPolicy(policyId: string, accountId: string): Promise<void> {
  const policy = await readPolicy(policyId);
  if (policy === null || policy.accountId !== accountId) {
    throw new ORPCError(ENTRY_ERROR_CODES.forbidden, { message: "无权限或方案不存在" });
  }
  if (policy.status !== "active") {
    throw invalidField(ENTRY_ERROR_CODES.invalid, "policyId", "archived");
  }
}

/** 黑白互斥冲突（409 `EC-21` + `data.conflictList`） */
function conflictsError(conflicts: EntryConflict[]): ORPCError<string, object> {
  return new ORPCError(ENTRY_ERROR_CODES.duplicateBlack, {
    message: "同值已在另一类列表中",
    data: { conflictList: conflicts },
  });
}

/**
 * 领域错误 → 对外错误码。
 *
 * @param error - 领域/幂等错误
 * @returns 对外错误（非领域错误原样返回）
 */
export function mapEntryError(error: unknown): unknown {
  if (error instanceof EntryDomainError) return mapDomainError(error);
  if (error instanceof IdempotencyDomainError) {
    return new ORPCError(ENTRY_ERROR_CODES.replay, { message: "同键不同体" });
  }
  return error;
}

/**
 * 领域错误码 → `EC-*`。
 *
 * @param error - 条目领域错误
 * @returns 对外错误
 */
function mapDomainError(error: EntryDomainError): unknown {
  const handlers: Record<EntryDomainError["code"], () => unknown> = {
    POLICY_NOT_FOUND: () =>
      new ORPCError(ENTRY_ERROR_CODES.forbidden, { message: "无权限或方案不存在" }),
    ARCHIVED: () => invalidField(ENTRY_ERROR_CODES.invalid, "policyId", "archived"),
    NOT_FOUND: () => new ORPCError(ENTRY_ERROR_CODES.notFound, { message: "条目不存在" }),
    DUPLICATE: () => new ORPCError(duplicateCode(error), { message: error.message }),
    CONFLICT: () => conflictsError(error.conflicts),
    QUOTA_EXCEEDED: () =>
      new ORPCError(ENTRY_ERROR_CODES.quotaExceeded, { message: "自建条目额度已用尽" }),
    REVISION_CONFLICT: () =>
      new ORPCError(ENTRY_ERROR_CODES.revisionConflict, {
        message: "条目已被修改，请刷新后重试",
        data: { reason: "entry_revision_conflict" },
      }),
    SOURCE_READONLY: () =>
      new ORPCError(ENTRY_ERROR_CODES.forbidden, {
        message: "来源条目只读，请复制为自定义条目",
        data: { hint: "COPY_AS_USER" },
      }),
  };
  return handlers[error.code]();
}

/**
 * 重复条目的错误码（白名单 `EC-23`、黑名单 `EC-21`）。
 *
 * @param error - 领域错误
 * @returns `EC-*` 码
 */
export function duplicateCode(error: EntryDomainError): string {
  return error.message.includes("白名单")
    ? ENTRY_ERROR_CODES.duplicateWhite
    : ENTRY_ERROR_CODES.duplicateBlack;
}

/**
 * 额度超限（409 `EC-22` + 当前用量）。
 *
 * @param usage - 账号用量
 * @param quota - 账号额度
 * @returns 对外错误
 */
export function quotaError(usage: QuotaUsage, quota: number): ORPCError<string, object> {
  return new ORPCError(ENTRY_ERROR_CODES.quotaExceeded, {
    message: "自建条目额度已用尽",
    data: { used: usage.total, quota },
  });
}

/**
 * 解析规则值（`pattern` 与 `domain` 二选一）。
 *
 * @param input - 端侧入参
 * @returns 原始值
 */
export function resolvePatternInput(input: {
  pattern?: string | undefined;
  domain?: string | undefined;
}): { raw: string } {
  if (input.pattern !== undefined && input.domain !== undefined) {
    throw invalidField(ENTRY_ERROR_CODES.invalid, "pattern", "mutually_exclusive");
  }
  const raw = input.pattern ?? input.domain;
  if (raw === undefined) throw invalidField(ENTRY_ERROR_CODES.invalid, "pattern", "required");
  return { raw };
}

/**
 * 规范化或抛 422 `EC-20` / `EC-55`。
 *
 * @param raw - 原始值
 * @param kind - 条目类别
 * @param declaredType - 端侧声明的类型
 * @returns 规范化值与最终类型
 */
export function normalizeOrThrow(
  raw: string,
  kind: EntryKind,
  declaredType: string | undefined,
): { pattern: string; entryType: "domain" | "wildcard" | "regex" | "adblock" } {
  const normalized = normalizePattern(raw, kind, declaredType);
  if (!normalized.ok) {
    if (normalized.reason === "type_not_allowed") {
      throw invalidField(ENTRY_ERROR_CODES.invalid, "entryType", "not_allowed_for_kind");
    }
    throw new ORPCError(ENTRY_ERROR_CODES.syntax, {
      message: "规则语法非法",
      data: { field: "pattern", reason: normalized.reason },
    });
  }
  return { pattern: normalized.pattern, entryType: normalized.entryType };
}

/**
 * 方案下的账号额度快照。
 *
 * @param accountId - 账号标识
 * @returns 用量、额度与五类明细
 */
export async function quotaSnapshot(
  accountId: string,
): Promise<{ usage: QuotaUsage; quota: number; breakdown: QuotaBreakdown }> {
  const usage = await countQuotaUsage(accountId);
  const quota = ruleQuotaLimit(await resolveEntitlementTier(accountId));
  return { usage, quota, breakdown: toBreakdown(usage, quota) };
}

/** 账号级额度摘要（端侧信封用 `used`/`limit`） */
export function quotaSummary(used: number, quota: number): QuotaSummary {
  return { used, limit: quota };
}
/**
 * 组装 `validateOnly` 预览（不落库、不加版本、不占额度）。
 */
export function previewBody(input: {
  kind: EntryKind;
  entryType: EntryDto["entryType"];
  raw: string;
  pattern: string;
  note: string | null;
  category: string | null;
  now: Date;
  snapshot: { usage: { total: number }; quota: number; breakdown: QuotaBreakdown };
}): EntryCreatedBody {
  const stamp = input.now.toISOString();
  return {
    entry: {
      entryId: "",
      kind: input.kind,
      entryType: input.entryType,
      pattern: input.raw,
      normalizedPattern: input.pattern,
      origin: "user",
      sourceId: null,
      enabled: true,
      readOnly: false,
      note: input.note,
      category: input.category,
      ruleClass: input.kind === "whitelist" ? "user_white" : "user_black",
      createdAt: stamp,
      updatedAt: stamp,
    },
    compile: { status: "ok", reason: null },
    quota: quotaSummary(input.snapshot.usage.total, input.snapshot.quota),
    quotaBreakdown: input.snapshot.breakdown,
    dedupedCount: 0,
  };
}
/**
 * 修改补丁（`pattern`/`domain` 二选一并规范化）。
 */
export function resolveUpdatePatch(
  input: {
    pattern?: string | undefined;
    domain?: string | undefined;
    note?: string | null | undefined;
    category?: string | null | undefined;
    enabled?: boolean | undefined;
  },
  kind: EntryKind,
): {
  patch: {
    pattern?: string;
    rawPattern?: string;
    note?: string | null;
    category?: string | null;
    enabled?: boolean;
  };
} {
  const patch: {
    pattern?: string;
    rawPattern?: string;
    note?: string | null;
    category?: string | null;
    enabled?: boolean;
  } = {};
  if (input.pattern !== undefined || input.domain !== undefined) {
    const { raw } = resolvePatternInput(input);
    patch.pattern = normalizeOrThrow(raw, kind, undefined).pattern;
    patch.rawPattern = raw;
  }
  if (input.note !== undefined) patch.note = input.note;
  if (input.category !== undefined) patch.category = input.category;
  if (input.enabled !== undefined) patch.enabled = input.enabled;
  return { patch };
}
