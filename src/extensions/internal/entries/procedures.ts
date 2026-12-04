/**
 * 条目域过程实现（P2-02：APP API-19~API-22）。
 *
 * 顺序（APP 明文）：字段/语法校验 → 方案归属与归档 → 幂等键 → 额度 → 频控 → 事务写入。
 * 额度在事务内按账号全部活跃集重算，超限整批回滚 409 `EC-22`。
 * 共享件（DTO 映射、分页锚、错误映射、输入解析）在 `./shared.ts`。
 */
import { implement } from "@orpc/server";

import { resolveEntitlementTier } from "@/data/billing";
import type { DbClient } from "@/data/client";
import {
  EntryDomainError,
  countQuotaUsage,
  createEntry,
  deleteEntry,
  listEntries,
  readEntry,
  updateEntry,
} from "@/data/entries";
import type { EntryKind } from "@/data/entries";
import { runIdempotent } from "@/data/idempotency";
import { ENTRY_ERROR_CODES, entriesContract } from "@/extensions/internal/entries/contracts";
import {
  CREATE_ENDPOINT,
  DELETE_ENDPOINT,
  DEFAULT_PAGE_SIZE,
  READ_LIMIT,
  UPDATE_ENDPOINT,
  WRITE_CODES,
  WRITE_LIMIT,
  decodeCursor,
  encodeCursor,
  mapEntryError,
  normalizeOrThrow,
  previewBody,
  quotaSummary,
  resolveUpdatePatch,
  quotaError,
  quotaSnapshot,
  requireOwnedPolicy,
  resetEntryRateLimits,
  resolvePatternInput,
  toBreakdown,
  toDto,
  toKindFilter,
  type EntryCreatedBody,
  type EntryDeletedBody,
  type EntryDto,
  type EntryUpdatedBody,
} from "@/extensions/internal/entries/shared";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { appAuthMiddleware } from "@/extensions/internal/rule-data/middleware";
import {
  invalidField,
  requireIdempotencyKey as requireSharedIdempotencyKey,
  requireMasterAccount,
  takeRateLimit,
} from "@/extensions/internal/shared/app-write";
import { ruleQuotaLimit } from "@/lib/contract/entitlements";
import type { Context } from "@/server/context";

export { resetEntryRateLimits };

/** 读取并校验幂等键（缺失或非 UUIDv7 → 422 `EC-55`） */
function requireIdempotencyKey(headers: Headers): string {
  return requireSharedIdempotencyKey(WRITE_CODES, headers);
}

/** 新建输入指纹（同键不同体的判定依据） */
function createFingerprint(input: Record<string, unknown>): string {
  return JSON.stringify(input);
}

/** 修改输入指纹 */
function updateFingerprint(input: Record<string, unknown>): string {
  return JSON.stringify(input);
}

/** 空补丁拦截（APP API-21：空 body 422 `EC-55`）。 */
function assertPatchNotEmpty(input: {
  pattern?: string | undefined;
  domain?: string | undefined;
  note?: string | null | undefined;
  category?: string | null | undefined;
  enabled?: boolean | undefined;
}): void {
  if (
    input.pattern === undefined &&
    input.domain === undefined &&
    input.note === undefined &&
    input.category === undefined &&
    input.enabled === undefined
  ) {
    throw invalidField(ENTRY_ERROR_CODES.invalid, "body", "empty");
  }
}

/** 条目域实现器 */
const impl = implement(entriesContract).$context<Context>().use(appAuthMiddleware);

/** 列表（keyset 分页，`limit + 1` 探测是否还有下一页）。 */
const list = impl.listEntries.handler(async ({ input, context }) => {
  const accountId = await requireMasterAccount(context, WRITE_CODES);
  await requireOwnedPolicy(input.policyId, accountId);
  takeRateLimit(
    READ_LIMIT,
    WRITE_CODES,
    `acct:${accountId}`,
    context.resHeaders,
    "ENTRY_READ_RATE_LIMITED",
  );

  const limit = input.pageSize ?? DEFAULT_PAGE_SIZE;
  const records = await listEntries({
    policyId: input.policyId,
    kind: toKindFilter(input.kind),
    q: input.q,
    cursor: decodeCursor(input.cursor),
    limit: limit + 1,
  });
  const page = records.slice(0, limit);
  const last = page.at(-1);
  const [snapshot, thisPolicyQuota] = await Promise.all([
    quotaSnapshot(accountId),
    countPolicyEntries(input.policyId),
  ]);

  return {
    items: page.map(toDto),
    nextCursor: records.length > limit && last !== undefined ? encodeCursor(last) : null,
    hasMore: records.length > limit,
    quota: quotaSummary(snapshot.usage.total, snapshot.quota),
    thisPolicyQuota,
    quotaBreakdown: snapshot.breakdown,
  };
});

/**
 * 统计本方案条目数（列表回显 `thisPolicyQuota`）。
 *
 * @param policyId - 方案标识
 * @returns 条目数
 */
async function countPolicyEntries(policyId: string): Promise<number> {
  const records = await listEntries({ policyId, limit: Number.MAX_SAFE_INTEGER });
  return records.length;
}

/**
 * 事务内新建（额度 → 频控 → 写库 → 重算额度）。
 */
async function createInTransaction(args: {
  input: {
    policyId: string;
    kind: EntryKind;
    entryType?: EntryDto["entryType"] | undefined;
    note?: string | undefined;
    category?: string | undefined;
  };
  accountId: string;
  raw: string;
  pattern: string;
  entryType: EntryDto["entryType"];
  now: Date;
  client: DbClient;
  resHeaders: Headers | undefined;
}): Promise<EntryCreatedBody> {
  const quota = ruleQuotaLimit(await resolveEntitlementTier(args.accountId));
  const usage = await countQuotaUsage(args.accountId, args.client);
  if (usage.total >= quota) throw quotaError(usage, quota);

  takeRateLimit(
    WRITE_LIMIT,
    WRITE_CODES,
    `acct:${args.accountId}`,
    args.resHeaders,
    "ENTRY_WRITE_RATE_LIMITED",
  );

  const { record } = await createEntry({
    policyId: args.input.policyId,
    accountId: args.accountId,
    kind: args.input.kind,
    entryType: args.entryType,
    pattern: args.pattern,
    rawPattern: args.raw,
    note: args.input.note ?? null,
    category: args.input.category ?? null,
    now: args.now,
    client: args.client,
  });

  const [after] = await Promise.all([
    countQuotaUsage(args.accountId, args.client),
    writeOperationAudit({
      action: "entry.create",
      resource: "policy_entry",
      targetId: record.entryId,
      summary: `新增条目 ${record.pattern}`,
      actorRole: "app-account",
      status: "success",
      metadata: { policyId: args.input.policyId, kind: args.input.kind },
    }),
  ]);

  return {
    entry: toDto(record),
    compile: { status: "ok", reason: null },
    quota: quotaSummary(after.total, quota),
    quotaBreakdown: toBreakdown(after, quota),
    dedupedCount: 0,
  };
}

/**
 * 新增条目（`validateOnly` 免幂等键）。
 */
const create = impl.createEntry.handler(async ({ input, context }) => {
  const accountId = await requireMasterAccount(context, WRITE_CODES);
  await requireOwnedPolicy(input.policyId, accountId);

  const { raw } = resolvePatternInput(input);
  const { pattern, entryType } = normalizeOrThrow(raw, input.kind, input.entryType);
  const now = new Date();
  const snapshot = await quotaSnapshot(accountId);

  if (input.validateOnly === true) {
    return {
      ...previewBody({
        kind: input.kind,
        entryType,
        raw,
        pattern,
        note: input.note ?? null,
        category: input.category ?? null,
        now,
        snapshot,
      }),
      replayed: false,
    };
  }

  const key = requireIdempotencyKey(context.headers);
  try {
    const result = await runIdempotent<EntryCreatedBody>({
      scope: `acct:${accountId}`,
      endpoint: CREATE_ENDPOINT,
      key,
      requestHash: createFingerprint({
        policyId: input.policyId,
        kind: input.kind,
        entryType,
        pattern,
        note: input.note ?? null,
        category: input.category ?? null,
      }),
      now,
      run: async (client) => ({
        code: "OK",
        body: await createInTransaction({
          input,
          accountId,
          raw,
          pattern,
          entryType,
          now,
          client,
          resHeaders: context.resHeaders,
        }),
      }),
    });
    return { ...result.body, replayed: result.replayed };
  } catch (error) {
    throw mapEntryError(error);
  }
});

/**
 * 读条目类别（改值时用于规范化，条目不存则 404）。
 */
async function readEntryKind(entryId: string, client: DbClient): Promise<EntryKind> {
  const record = await readEntry(entryId, client);
  if (record === null) throw new EntryDomainError("NOT_FOUND", "条目不存在");
  return record.kind;
}

/**
 * 事务内修改（写频控 → 更新 → 重算额度 → 审计）。
 */
async function updateInTransaction(args: {
  input: {
    policyId: string;
    entryId: string;
    pattern?: string | undefined;
    domain?: string | undefined;
    note?: string | null | undefined;
    category?: string | null | undefined;
    enabled?: boolean | undefined;
    expectedUpdatedAt?: string | undefined;
  };
  accountId: string;
  kind: EntryKind;
  patch: {
    pattern?: string;
    rawPattern?: string;
    note?: string | null;
    category?: string | null;
    enabled?: boolean;
  };
  expectedUpdatedAt: Date | undefined;
  now: Date;
  client: DbClient;
  resHeaders: Headers | undefined;
}): Promise<EntryUpdatedBody> {
  takeRateLimit(
    WRITE_LIMIT,
    WRITE_CODES,
    `acct:${args.accountId}`,
    args.resHeaders,
    "ENTRY_WRITE_RATE_LIMITED",
  );

  const record = await updateEntry({
    entryId: args.input.entryId,
    policyId: args.input.policyId,
    accountId: args.accountId,
    patch: args.patch,
    expectedUpdatedAt: args.expectedUpdatedAt,
    now: args.now,
    client: args.client,
  });

  const quota = ruleQuotaLimit(await resolveEntitlementTier(args.accountId));
  const usage = await countQuotaUsage(args.accountId, args.client);
  await writeOperationAudit({
    action: "entry.update",
    resource: "policy_entry",
    targetId: record.entryId,
    summary: `修改条目 ${record.pattern}`,
    actorRole: "app-account",
    status: "success",
    metadata: { policyId: args.input.policyId, kind: args.kind },
  });

  return {
    entry: toDto(record),
    quota: quotaSummary(usage.total, quota),
    quotaBreakdown: toBreakdown(usage, quota),
  };
}

/**
 * 修改条目。
 */
const update = impl.updateEntry.handler(async ({ input, context }) => {
  const accountId = await requireMasterAccount(context, WRITE_CODES);
  await requireOwnedPolicy(input.policyId, accountId);
  assertPatchNotEmpty(input);

  const key = requireIdempotencyKey(context.headers);
  const now = new Date();
  const expectedUpdatedAt =
    input.expectedUpdatedAt === undefined ? undefined : new Date(input.expectedUpdatedAt);

  try {
    const result = await runIdempotent<EntryUpdatedBody>({
      scope: `acct:${accountId}`,
      endpoint: UPDATE_ENDPOINT,
      key,
      requestHash: updateFingerprint({
        policyId: input.policyId,
        entryId: input.entryId,
        pattern: input.pattern ?? input.domain ?? null,
        note: input.note ?? null,
        category: input.category ?? null,
        enabled: input.enabled ?? null,
        expectedUpdatedAt: input.expectedUpdatedAt ?? null,
      }),
      now,
      run: async (client) => {
        const kind = await readEntryKind(input.entryId, client);
        const { patch } = resolveUpdatePatch(input, kind);
        return {
          code: "OK",
          body: await updateInTransaction({
            input,
            accountId,
            kind,
            patch,
            expectedUpdatedAt,
            now,
            client,
            resHeaders: context.resHeaders,
          }),
        };
      },
    });
    return { ...result.body, replayed: result.replayed };
  } catch (error) {
    throw mapEntryError(error);
  }
});

/**
 * 事务内删除（写频控 → 软删 → 重算额度 → 审计）。
 */
async function deleteInTransaction(args: {
  input: { policyId: string; entryId: string; reason?: string | undefined };
  accountId: string;
  now: Date;
  client: DbClient;
  resHeaders: Headers | undefined;
}): Promise<EntryDeletedBody> {
  takeRateLimit(
    WRITE_LIMIT,
    WRITE_CODES,
    `acct:${args.accountId}`,
    args.resHeaders,
    "ENTRY_WRITE_RATE_LIMITED",
  );

  const { tombstoneUntil } = await deleteEntry({
    entryId: args.input.entryId,
    policyId: args.input.policyId,
    accountId: args.accountId,
    now: args.now,
    client: args.client,
  });

  const quota = ruleQuotaLimit(await resolveEntitlementTier(args.accountId));
  const usage = await countQuotaUsage(args.accountId, args.client);
  await writeOperationAudit({
    action: "entry.delete",
    resource: "policy_entry",
    targetId: args.input.entryId,
    summary: "删除条目（软删 90 天墓碑）",
    actorRole: "app-account",
    status: "success",
    metadata: { policyId: args.input.policyId, reason: args.input.reason ?? null },
  });

  return {
    status: "ok",
    quota: quotaSummary(usage.total, quota),
    quotaBreakdown: toBreakdown(usage, quota),
    tombstoneUntil: tombstoneUntil.toISOString(),
  };
}

/**
 * 删除条目。
 */
const remove = impl.deleteEntry.handler(async ({ input, context }) => {
  const accountId = await requireMasterAccount(context, WRITE_CODES);
  await requireOwnedPolicy(input.policyId, accountId);

  const key = requireIdempotencyKey(context.headers);
  const now = new Date();

  try {
    const result = await runIdempotent<EntryDeletedBody>({
      scope: `acct:${accountId}`,
      endpoint: DELETE_ENDPOINT,
      key,
      requestHash: updateFingerprint({
        policyId: input.policyId,
        entryId: input.entryId,
        kind: input.kind ?? null,
        reason: input.reason ?? null,
      }),
      now,
      run: async (client) => ({
        code: "OK",
        body: await deleteInTransaction({
          input,
          accountId,
          now,
          client,
          resHeaders: context.resHeaders,
        }),
      }),
    });
    return { ...result.body, replayed: result.replayed };
  } catch (error) {
    throw mapEntryError(error);
  }
});

/** 条目域路由（挂到 `internalAppRouter.entries`） */
export const entriesRouter = {
  listEntries: list,
  createEntry: create,
  updateEntry: update,
  deleteEntry: remove,
};
