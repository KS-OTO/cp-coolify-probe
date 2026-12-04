/**
 * 防护方案 DAL（`rule_sets`，P2-01）。
 *
 * 语义边界（`docs/requirements/app-v2-api-integration-plan.md` C-22/C-23）：
 * - 一账号最多 1 个非归档方案：由部分唯一索引兜底，并发下第二个插入失败 → `LIMIT_REACHED`；
 * - 改名是**策略对象变更**（`policyRevision + 1`），带 `expectedRevision` 时走 CAS；
 * - 归档集只读：任何写入都返回 `ARCHIVED`。
 *
 * 写操作接受可选的 `DbClient`：调用方在幂等事务内传入 `tx`，保证
 * 「幂等键落库 + 业务写入」同提交（见 `src/data/idempotency.ts`）。
 */
import "server-only";
import { and, asc, count, eq, sql } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { ruleSets } from "@/db/schema/policies";
import { prefixedId } from "@/lib/contract/id";
/** 方案状态 */
export type PolicyStatus = "active" | "archived";

/** 方案读模型 */
export interface PolicyRecord {
  /** `pp_` + 26 位 Crockford ULID */
  policyId: string;
  /** 归属账号 */
  accountId: string;
  /** 展示名 */
  name: string;
  /** 状态 */
  status: PolicyStatus;
  /** 策略对象版本 */
  policyRevision: number;
  /** 条目版本 */
  entriesRevision: number;
  /** 网络策略版本 */
  networkPolicyRevision: number;
  /** 合并规范版本 */
  mergeSpecVersion: string;
  /** 创建时间 */
  createdAt: Date;
  /** 最后更新时间 */
  updatedAt: Date;
}

/** 领域错误码（由调用方映射到 `EC-*`） */
export type PolicyDomainErrorCode =
  | "NOT_FOUND"
  | "LIMIT_REACHED"
  | "REVISION_CONFLICT"
  | "ARCHIVED";

/** 领域错误 */
export class PolicyDomainError extends Error {
  readonly code: PolicyDomainErrorCode;

  constructor(code: PolicyDomainErrorCode, message: string) {
    super(message);
    this.name = "PolicyDomainError";
    this.code = code;
  }
}

/** 行 → 读模型（未知状态收敛为 `archived`，宁可只读也不误放行写入） */
function toRecord(row: typeof ruleSets.$inferSelect): PolicyRecord {
  return {
    policyId: row.policyId,
    accountId: row.accountId,
    name: row.name,
    status: row.status === "active" ? "active" : "archived",
    policyRevision: row.policyRevision,
    entriesRevision: row.entriesRevision,
    networkPolicyRevision: row.networkPolicyRevision,
    mergeSpecVersion: row.mergeSpecVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** 读方案（不存在返回 null） */
export async function readPolicy(
  policyId: string,
  client?: DbClient,
): Promise<PolicyRecord | null> {
  const rows = await resolveClient(client)
    .select()
    .from(ruleSets)
    .where(eq(ruleSets.policyId, policyId))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toRecord(row);
}

/** 统计账号下非归档方案数 */
export async function countPolicies(accountId: string, client?: DbClient): Promise<number> {
  const rows = await resolveClient(client)
    .select({ total: count() })
    .from(ruleSets)
    .where(and(eq(ruleSets.accountId, accountId), eq(ruleSets.status, "active")));
  return rows[0]?.total ?? 0;
}

/** 列出账号下方案（创建时间升序，测试与管理面复用） */
export async function listPolicies(accountId: string, client?: DbClient): Promise<PolicyRecord[]> {
  const rows = await resolveClient(client)
    .select()
    .from(ruleSets)
    .where(eq(ruleSets.accountId, accountId))
    .orderBy(asc(ruleSets.createdAt));
  return rows.map(toRecord);
}

/**
 * 建集。
 *
 * @param input - 账号、名称、时间与可选事务客户端
 * @returns 新建方案
 * @throws {PolicyDomainError} `LIMIT_REACHED` 已达上限
 */
export async function createPolicy(input: {
  accountId: string;
  name: string;
  now: Date;
  client?: DbClient;
}): Promise<PolicyRecord> {
  const row: typeof ruleSets.$inferInsert = {
    policyId: prefixedId("policy"),
    accountId: input.accountId,
    name: input.name,
    status: "active",
    createdAt: input.now,
    updatedAt: input.now,
  };

  try {
    const inserted = await resolveClient(input.client).insert(ruleSets).values(row).returning();
    const created = inserted[0];
    if (created === undefined) {
      throw new PolicyDomainError("LIMIT_REACHED", "方案写入未返回行");
    }
    return toRecord(created);
  } catch (error) {
    // 部分唯一索引冲突：并发创建第 2 个非归档方案
    if (isUniqueViolation(error)) {
      throw new PolicyDomainError("LIMIT_REACHED", "已达到方案数量上限");
    }
    throw error;
  }
}

/**
 * 改名（策略对象变更，`policyRevision + 1`）。
 *
 * @param input - 方案、账号、新名、期望版本（可选）、时间与可选事务客户端
 * @returns 改名后的方案与旧名
 * @throws {PolicyDomainError} `NOT_FOUND` / `ARCHIVED` / `REVISION_CONFLICT`
 */
export async function renamePolicy(input: {
  policyId: string;
  accountId: string;
  name: string;
  expectedRevision?: number;
  now: Date;
  client?: DbClient;
}): Promise<{ record: PolicyRecord; previousName: string }> {
  const client = resolveClient(input.client);
  const rows = await client
    .select()
    .from(ruleSets)
    .where(and(eq(ruleSets.policyId, input.policyId), eq(ruleSets.accountId, input.accountId)))
    .for("update")
    .limit(1);
  const current = rows[0];
  if (current === undefined) {
    throw new PolicyDomainError("NOT_FOUND", "方案不存在或不属于当前账号");
  }
  if (current.status !== "active") {
    throw new PolicyDomainError("ARCHIVED", "方案已归档，只读");
  }
  if (input.expectedRevision !== undefined && input.expectedRevision !== current.policyRevision) {
    throw new PolicyDomainError("REVISION_CONFLICT", "策略版本已变更，请重新拉取");
  }

  const updated = await client
    .update(ruleSets)
    .set({
      name: input.name,
      policyRevision: sql`${ruleSets.policyRevision} + 1`,
      updatedAt: input.now,
    })
    .where(eq(ruleSets.policyId, input.policyId))
    .returning();
  const row = updated[0];
  if (row === undefined) {
    throw new PolicyDomainError("NOT_FOUND", "方案更新未返回行");
  }
  return { record: toRecord(row), previousName: current.name };
}

/** 判定 PG 唯一约束冲突（23505）；带 `cause` 的包装错误一并识别 */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "23505") return true;
  if ("cause" in error) return isUniqueViolation(error.cause);
  return false;
}
