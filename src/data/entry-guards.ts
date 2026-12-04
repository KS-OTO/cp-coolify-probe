/**
 * 规则条目守卫（P2-02）：方案校验、去重、黑白互斥、幂等重建。
 *
 * 全部函数都接受 `DbClient`（事务客户端），保证与幂等键同事务提交。
 * 领域错误统一由 `EntryDomainError` 抛出，路由层负责映射到 `EC-*`。
 */
import "server-only";
import { and, desc, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";

import type { DbClient } from "@/data/client";
import {
  EntryDomainError,
  TOMBSTONE_TTL_MS,
  type EntryConflict,
  type EntryKind,
  type EntryType,
} from "@/data/entry-types";
import { ruleEntries } from "@/db/schema/entries";
import { ruleSets } from "@/db/schema/policies";

/** `rule_entries` 行类型 */
export type EntryRow = typeof ruleEntries.$inferSelect;

/**
 * 推进条目版本（C-23：只动 `entries_revision`，不动 `policy_revision`）。
 *
 * @param policyId - 方案标识
 * @param now - 当前时间
 * @param client - 事务客户端
 */
export async function bumpEntriesRevision(
  policyId: string,
  now: Date,
  client: DbClient,
): Promise<void> {
  await client
    .update(ruleSets)
    .set({ entriesRevision: sql`${ruleSets.entriesRevision} + 1`, updatedAt: now })
    .where(eq(ruleSets.policyId, policyId));
}

/**
 * 校验方案归属与状态（不存在与跨账号同响应，由路由层给 403 `EC-29`）。
 *
 * @param policyId - 方案标识
 * @param accountId - 账号标识
 * @param client - 事务客户端
 */
export async function requireActivePolicy(
  policyId: string,
  accountId: string,
  client: DbClient,
): Promise<void> {
  const rows = await client
    .select({ accountId: ruleSets.accountId, status: ruleSets.status })
    .from(ruleSets)
    .where(eq(ruleSets.policyId, policyId))
    .limit(1);
  const row = rows[0];
  if (row === undefined || row.accountId !== accountId) {
    throw new EntryDomainError("POLICY_NOT_FOUND", "方案不存在或不属于该账号");
  }
  if (row.status !== "active") {
    throw new EntryDomainError("ARCHIVED", "方案已归档，只读");
  }
}

/**
 * 列出同值的另一类活跃条目（黑白互斥判定）。
 *
 * @param policyId - 方案标识
 * @param kind - 本次写入的类别
 * @param pattern - 规范化值
 * @param client - 事务客户端
 * @returns 冲突条目清单
 */
export async function listConflicts(
  policyId: string,
  kind: EntryKind,
  pattern: string,
  client: DbClient,
): Promise<EntryConflict[]> {
  const rows = await client
    .select({ entryId: ruleEntries.entryId, kind: ruleEntries.kind, pattern: ruleEntries.pattern })
    .from(ruleEntries)
    .where(
      and(
        eq(ruleEntries.policyId, policyId),
        ne(ruleEntries.kind, kind),
        eq(ruleEntries.pattern, pattern),
        isNull(ruleEntries.deletedAt),
      ),
    );
  return rows.map((row) => ({
    entryId: row.entryId,
    kind: row.kind === "whitelist" ? "whitelist" : "blacklist",
    pattern: row.pattern,
  }));
}

/**
 * 命中同表活跃重复行即抛错（黑名单 `EC-21`、白名单 `EC-23`，由路由层按 `kind` 决定）。
 *
 * @param input - 去重键、排除项与事务客户端
 */
export async function assertNoDuplicate(input: {
  policyId: string;
  kind: EntryKind;
  entryType: EntryType;
  pattern: string;
  excludeEntryId?: string;
  client: DbClient;
}): Promise<void> {
  const rows = await input.client
    .select({ entryId: ruleEntries.entryId })
    .from(ruleEntries)
    .where(
      and(
        eq(ruleEntries.policyId, input.policyId),
        eq(ruleEntries.kind, input.kind),
        eq(ruleEntries.entryType, input.entryType),
        eq(ruleEntries.pattern, input.pattern),
        isNull(ruleEntries.deletedAt),
        ...(input.excludeEntryId === undefined
          ? []
          : [ne(ruleEntries.entryId, input.excludeEntryId)]),
      ),
    )
    .limit(1);
  if (rows.length > 0) {
    throw new EntryDomainError("DUPLICATE", "同表已存在相同条目");
  }
}

/**
 * 黑白互斥（同值不得同时在另一类）。
 *
 * @param input - 方案、类别、值与事务客户端
 */
export async function assertNoCrossConflict(input: {
  policyId: string;
  kind: EntryKind;
  pattern: string;
  client: DbClient;
}): Promise<void> {
  const conflicts = await listConflicts(input.policyId, input.kind, input.pattern, input.client);
  if (conflicts.length > 0) {
    throw new EntryDomainError("CONFLICT", "同值已在另一类列表中", conflicts);
  }
}

/**
 * 找同键最近一次墓碑行（`deleted_at` 非空）。
 *
 * @param input - 去重键与事务客户端
 * @returns 墓碑行；无则 `undefined`
 */
export async function findTombstone(input: {
  policyId: string;
  kind: EntryKind;
  entryType: EntryType;
  pattern: string;
  client: DbClient;
}): Promise<EntryRow | undefined> {
  const rows = await input.client
    .select()
    .from(ruleEntries)
    .where(
      and(
        eq(ruleEntries.policyId, input.policyId),
        eq(ruleEntries.kind, input.kind),
        eq(ruleEntries.entryType, input.entryType),
        eq(ruleEntries.pattern, input.pattern),
        isNotNull(ruleEntries.deletedAt),
      ),
    )
    .orderBy(desc(ruleEntries.deletedAt))
    .limit(1);
  return rows[0];
}

/**
 * 墓碑期内重建：复用原行并清空删除标记（`entryId` 不变、不额外占额度）。
 *
 * @param input - 墓碑行、新内容与事务客户端
 * @returns 复活后的行；墓碑过期返回 `undefined`
 */
export async function reviveTombstone(input: {
  tombstone: EntryRow;
  rawPattern: string;
  note: string | null;
  category: string | null;
  now: Date;
  client: DbClient;
}): Promise<EntryRow | undefined> {
  const { tombstone } = input;
  if (tombstone.deletedAt === null) return undefined;
  if (input.now.getTime() - tombstone.deletedAt.getTime() > TOMBSTONE_TTL_MS) return undefined;

  const updated = await input.client
    .update(ruleEntries)
    .set({
      rawPattern: input.rawPattern,
      note: input.note,
      category: input.category,
      enabled: true,
      deletedAt: null,
      updatedAt: input.now,
    })
    .where(eq(ruleEntries.entryId, tombstone.entryId))
    .returning();
  return updated[0];
}

/**
 * 读本方案下未删除的条目行。
 *
 * @param input - 条目与方案定位、事务客户端
 * @returns 行；不存在返回 `undefined`
 */
export async function findActiveEntry(input: {
  entryId: string;
  policyId: string;
  client: DbClient;
}): Promise<EntryRow | undefined> {
  const rows = await input.client
    .select()
    .from(ruleEntries)
    .where(
      and(
        eq(ruleEntries.entryId, input.entryId),
        eq(ruleEntries.policyId, input.policyId),
        isNull(ruleEntries.deletedAt),
      ),
    )
    .limit(1);
  return rows[0];
}
