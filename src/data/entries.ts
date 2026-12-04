/**
 * 规则条目 DAL（`rule_entries`，P2-02）。
 *
 * 语义（`D:/GitHub/moatbitx-app/docs/版本管理/v2.0/api_req/03_防护方案与策略对象.md:130-147`）：
 * - 同集去重键 = `policyId + kind + entryType + pattern`（活跃行）；
 * - 黑白互斥：同值的另一 `kind` 存在活跃行即冲突，返回冲突清单；
 * - 删除是软删（墓碑 90 天）：墓碑期内同键重建**复用同一行**（`entryId` 不变），
 *   不额外占额度；过期墓碑按全新条目处理；
 * - 任何条目写入只推进 `rule_sets.entries_revision`（C-23），不动 `policy_revision`。
 *
 * 守卫（方案校验 / 去重 / 互斥 / 墓碑）在 `src/data/entry-guards.ts`；本文件只做读写与映射。
 * 写操作接受会话事务客户端 `DbClient`，保证幂等键与业务写入同提交。
 */
import "server-only";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import {
  assertNoCrossConflict,
  assertNoDuplicate,
  bumpEntriesRevision,
  findActiveEntry,
  findTombstone,
  requireActivePolicy,
  reviveTombstone,
} from "@/data/entry-guards";
import {
  EntryDomainError,
  TOMBSTONE_TTL_MS,
  type EntryConflict,
  type EntryCursor,
  type EntryDomainErrorCode,
  type EntryKind,
  type EntryOrigin,
  type EntryRecord,
  type EntryType,
  type QuotaUsage,
} from "@/data/entry-types";
import { asEnum } from "@/db/rows";
import { ruleEntries } from "@/db/schema/entries";
import { ruleSets } from "@/db/schema/policies";
import { prefixedId } from "@/lib/contract/id";

export type {
  EntryConflict,
  EntryCursor,
  EntryDomainErrorCode,
  EntryKind,
  EntryOrigin,
  EntryRecord,
  EntryType,
  QuotaUsage,
};
export { EntryDomainError, TOMBSTONE_TTL_MS };

/** 规则条目类型全集（DB text 列 → 业务枚举） */
const ENTRY_TYPES = ["domain", "wildcard", "regex", "adblock"] as const;

/** 行 → 读模型 */
function toRecord(row: typeof ruleEntries.$inferSelect): EntryRecord {
  return {
    entryId: row.entryId,
    policyId: row.policyId,
    kind: row.kind === "whitelist" ? "whitelist" : "blacklist",
    entryType: asEnum(row.entryType, ENTRY_TYPES, "domain"),
    pattern: row.pattern,
    rawPattern: row.rawPattern,
    origin: row.origin === "source" ? "source" : "user",
    sourceId: row.sourceId,
    note: row.note,
    category: row.category,
    enabled: row.enabled,
    deletedAt: row.deletedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** 行类别归一（`kind` 列是文本） */
function toKind(value: string): EntryKind {
  return value === "whitelist" ? "whitelist" : "blacklist";
}

/**
 * 统计账号下用户条目用量。
 *
 * @param accountId - 账号标识
 * @param client - 可选事务客户端
 * @returns 按类别与合计的用量
 */
export async function countQuotaUsage(accountId: string, client?: DbClient): Promise<QuotaUsage> {
  const rows = await resolveClient(client)
    .select({ kind: ruleEntries.kind, total: count() })
    .from(ruleEntries)
    .innerJoin(ruleSets, eq(ruleSets.policyId, ruleEntries.policyId))
    .where(
      and(
        eq(ruleSets.accountId, accountId),
        eq(ruleEntries.origin, "user"),
        isNull(ruleEntries.deletedAt),
      ),
    )
    .groupBy(ruleEntries.kind);
  const usage: QuotaUsage = { blacklist: 0, whitelist: 0, total: 0 };
  for (const row of rows) {
    const total = row.total;
    if (row.kind === "whitelist") usage.whitelist += total;
    else usage.blacklist += total;
    usage.total += total;
  }
  return usage;
}

/** 读单条（墓碑行按不存在处理） */
export async function readEntry(entryId: string, client?: DbClient): Promise<EntryRecord | null> {
  const rows = await resolveClient(client)
    .select()
    .from(ruleEntries)
    .where(and(eq(ruleEntries.entryId, entryId), isNull(ruleEntries.deletedAt)))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toRecord(row);
}

/** 新建条目入参 */
export interface CreateEntryInput {
  policyId: string;
  accountId: string;
  kind: EntryKind;
  entryType: EntryType;
  pattern: string;
  rawPattern: string;
  note: string | null;
  category: string | null;
  now: Date;
  client: DbClient;
}

/**
 * 新建条目（墓碑期内同键重建复用原行）。
 *
 * @param input - 条目字段、时间与事务客户端
 * @returns 条目读模型与「是否复用墓碑」
 */
export async function createEntry(
  input: CreateEntryInput,
): Promise<{ record: EntryRecord; reusedTombstone: boolean }> {
  const { client } = input;
  await requireActivePolicy(input.policyId, input.accountId, client);
  await assertNoDuplicate(input);
  await assertNoCrossConflict(input);

  const tombstone = await findTombstone(input);
  const revived =
    tombstone === undefined
      ? undefined
      : await reviveTombstone({
          tombstone,
          rawPattern: input.rawPattern,
          note: input.note,
          category: input.category,
          now: input.now,
          client,
        });

  const row = revived ?? (await insertEntryRow(input));
  await bumpEntriesRevision(input.policyId, input.now, client);
  return { record: toRecord(row), reusedTombstone: tombstone !== undefined };
}

/**
 * 插入全新条目行。
 *
 * @param input - 条目字段与事务客户端
 * @returns 插入后的行
 */
async function insertEntryRow(input: CreateEntryInput): Promise<typeof ruleEntries.$inferSelect> {
  const inserted = await input.client
    .insert(ruleEntries)
    .values({
      entryId: prefixedId("entry"),
      policyId: input.policyId,
      kind: input.kind,
      entryType: input.entryType,
      pattern: input.pattern,
      rawPattern: input.rawPattern,
      origin: "user",
      note: input.note,
      category: input.category,
      enabled: true,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .returning();
  const row = inserted[0];
  if (row === undefined) throw new EntryDomainError("NOT_FOUND", "条目写入未返回行");
  return row;
}

/** 修改条目入参 */
export interface UpdateEntryInput {
  entryId: string;
  policyId: string;
  accountId: string;
  patch: {
    pattern?: string;
    rawPattern?: string;
    note?: string | null;
    category?: string | null;
    enabled?: boolean;
  };
  expectedUpdatedAt?: Date | undefined;
  now: Date;
  client: DbClient;
}

/**
 * 修改条目（`entryId` 不变；`origin=source` 只读）。
 *
 * @param input - 条目定位、补丁与事务客户端
 * @returns 更新后的读模型
 */
export async function updateEntry(input: UpdateEntryInput): Promise<EntryRecord> {
  const { client } = input;
  await requireActivePolicy(input.policyId, input.accountId, client);

  const row = await findActiveEntry(input);
  if (row === undefined) throw new EntryDomainError("NOT_FOUND", "条目不存在");
  assertWritable(row);
  assertFresh(row, input.expectedUpdatedAt);

  const kind = toKind(row.kind);
  const nextPattern = input.patch.pattern ?? row.pattern;
  if (nextPattern !== row.pattern) {
    await assertNoDuplicate({
      policyId: input.policyId,
      kind,
      entryType: asEnum(row.entryType, ENTRY_TYPES, "domain"),
      pattern: nextPattern,
      excludeEntryId: row.entryId,
      client,
    });
    await assertNoCrossConflict({ policyId: input.policyId, kind, pattern: nextPattern, client });
  }

  const updated = await client
    .update(ruleEntries)
    .set({
      pattern: nextPattern,
      rawPattern:
        nextPattern === row.pattern ? (input.patch.rawPattern ?? row.rawPattern) : nextPattern,
      note: input.patch.note === undefined ? row.note : input.patch.note,
      category: input.patch.category === undefined ? row.category : input.patch.category,
      enabled: input.patch.enabled ?? row.enabled,
      updatedAt: input.now,
    })
    .where(eq(ruleEntries.entryId, row.entryId))
    .returning();
  const next = updated[0];
  if (next === undefined) throw new EntryDomainError("NOT_FOUND", "条目更新未返回行");

  await bumpEntriesRevision(input.policyId, input.now, client);
  return toRecord(next);
}

/**
 * 来源条目只读（`EC-29` + `hint=COPY_AS_USER`）。
 *
 * @param row - 当前行
 */
function assertWritable(row: typeof ruleEntries.$inferSelect): void {
  if (row.origin !== "user") {
    throw new EntryDomainError("SOURCE_READONLY", "来源条目只读，请复制为自定义条目");
  }
}

/**
 * 乐观锁：端侧 `expectedUpdatedAt` 落后于库内行即冲突（`EC-82`）。
 *
 * @param row - 当前行
 * @param expectedUpdatedAt - 端侧期望的更新时间
 */
function assertFresh(
  row: typeof ruleEntries.$inferSelect,
  expectedUpdatedAt: Date | undefined,
): void {
  if (expectedUpdatedAt === undefined) return;
  if (row.updatedAt.getTime() > expectedUpdatedAt.getTime()) {
    throw new EntryDomainError("REVISION_CONFLICT", "条目已被修改，请刷新后重试");
  }
}

/** 删除条目入参 */
export interface DeleteEntryInput {
  entryId: string;
  policyId: string;
  accountId: string;
  now: Date;
  client: DbClient;
}

/**
 * 删除条目（软删 + 墓碑 90 天）。
 *
 * @param input - 条目定位与事务客户端
 * @returns 墓碑到期时间
 */
export async function deleteEntry(input: DeleteEntryInput): Promise<{ tombstoneUntil: Date }> {
  const { client } = input;
  await requireActivePolicy(input.policyId, input.accountId, client);

  const row = await findActiveEntry(input);
  if (row === undefined) throw new EntryDomainError("NOT_FOUND", "条目不存在或已删除");
  if (row.origin !== "user") {
    throw new EntryDomainError("SOURCE_READONLY", "来源条目只读，请关闭来源");
  }

  await client
    .update(ruleEntries)
    .set({ deletedAt: input.now, updatedAt: input.now })
    .where(eq(ruleEntries.entryId, row.entryId));
  await bumpEntriesRevision(input.policyId, input.now, client);
  return { tombstoneUntil: new Date(input.now.getTime() + TOMBSTONE_TTL_MS) };
}

/**
 * 列出活跃条目（keyset 分页；`q` 按规范化值子串匹配）。
 *
 * @param input - 方案、过滤、锚与页大小
 * @returns 条目读模型（最多 `limit` 条）
 */
export async function listEntries(input: {
  policyId: string;
  kind?: EntryKind | undefined;
  q?: string | undefined;
  cursor?: EntryCursor | undefined;
  limit: number;
  client?: DbClient;
}): Promise<EntryRecord[]> {
  const conditions = [
    eq(ruleEntries.policyId, input.policyId),
    isNull(ruleEntries.deletedAt),
    ...(input.kind === undefined ? [] : [eq(ruleEntries.kind, input.kind)]),
    ...(input.q === undefined ? [] : [sql`${ruleEntries.pattern} like ${`%${input.q}%`}`]),
    ...(input.cursor === undefined
      ? []
      : [
          sql`(${ruleEntries.updatedAt}, ${ruleEntries.entryId}) < (${input.cursor.updatedAt.toISOString()}::timestamptz, ${input.cursor.entryId})`,
        ]),
  ];

  const rows = await resolveClient(input.client)
    .select()
    .from(ruleEntries)
    .where(and(...conditions))
    .orderBy(desc(ruleEntries.updatedAt), desc(ruleEntries.entryId))
    .limit(input.limit);
  return rows.map(toRecord);
}
