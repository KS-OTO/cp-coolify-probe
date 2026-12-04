/**
 * 策略域过程实现（P2-01：建集 / 改名）。
 *
 * 鉴权：账号通道（better-auth JWT）+ `master`。`member` 或子设备一律 403 `EC-29`
 * （APP `03` API-58/API-11 鉴权段）。
 *
 * 幂等：`Idempotency-Key` 必填（UUIDv7），作用域 `accountId+endpoint+key`，
 * 与业务写入同事务（`runIdempotent`），同键不同体 409 `EC-98`。
 *
 * 顺序（APP 明文）：字段校验 → 幂等键 → 额度（`EC-72` 优先于频控）→ 频控 → 写入。
 */
import { ORPCError, implement } from "@orpc/server";

import { resolveEntitlementTier } from "@/data/billing";
import { IdempotencyDomainError, runIdempotent } from "@/data/idempotency";
import { PolicyDomainError, countPolicies, createPolicy, renamePolicy } from "@/data/policies";
import type { PolicyRecord } from "@/data/policies";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { applyProcedures } from "@/extensions/internal/policies/apply-procedures";
import { POLICY_ERROR_CODES, policiesContract } from "@/extensions/internal/policies/contracts";
import { snapshotProcedures } from "@/extensions/internal/policies/snapshot-procedures";
import { appAuthMiddleware } from "@/extensions/internal/rule-data/middleware";
import {
  type AppWriteErrorCodes,
  invalidField as sharedInvalidField,
  requireIdempotencyKey as sharedRequireIdempotencyKey,
  requireMasterAccount,
  takeRateLimit,
} from "@/extensions/internal/shared/app-write";
import { MAX_POLICIES, normalizePolicyName, ruleQuotaLimit } from "@/lib/contract/entitlements";
import { createSlidingWindowLimiter } from "@/lib/contract/rate-limit";
import type { Context } from "@/server/context";

/** 建集频控额度（APP API-58：3 次/分钟/账号） */
const CREATE_LIMIT_MAX = 3;
/** 改名频控额度（APP API-11：5 次/分钟/账号） */
const RENAME_LIMIT_MAX = 5;
/** 写操作频控窗口 */
const WRITE_WINDOW_MS = 60_000;

const CREATE_LIMIT = createSlidingWindowLimiter({
  limit: CREATE_LIMIT_MAX,
  windowMs: WRITE_WINDOW_MS,
});
const RENAME_LIMIT = createSlidingWindowLimiter({
  limit: RENAME_LIMIT_MAX,
  windowMs: WRITE_WINDOW_MS,
});

/** 建集端点标识（幂等作用域的一部分） */
const CREATE_ENDPOINT = "POST /api/v1/policies";
/** 改名端点标识 */
const RENAME_ENDPOINT = "PATCH /api/v1/policies/{policyId}";

/** 方案摘要（对外形状） */
interface PolicySummary {
  policyId: string;
  name: string;
  status: "active" | "archived";
  policyRevision: number;
  entriesRevision: number;
  mergeSpecVersion: string;
  createdAt: string;
  updatedAt: string;
}

/** 建集响应（不含 `replayed`，由幂等层补齐） */
interface CreateBody {
  policy: PolicySummary;
  ownerAccountId: string;
  role: "master";
  activePolicyId: string;
  networkPolicy: { revision: number };
  limits: { maxPolicies: number };
  quota: { rule: { used: number; limit: number } };
}

/** 改名响应（不含 `replayed`） */
interface RenameBody {
  policy: PolicySummary;
  previousName: string;
  policyRevision: number;
  updatedAt: string;
}

/** 重置频控（仅测试） */
export function resetPolicyRateLimits(): void {
  CREATE_LIMIT.reset();
  RENAME_LIMIT.reset();
}

/** 方案读模型 → 摘要 */
function toSummary(record: PolicyRecord): PolicySummary {
  return {
    policyId: record.policyId,
    name: record.name,
    status: record.status,
    policyRevision: record.policyRevision,
    entriesRevision: record.entriesRevision,
    mergeSpecVersion: record.mergeSpecVersion,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** 策略域错误码集合（供公共写骨架使用） */
const WRITE_CODES: AppWriteErrorCodes = {
  notAuthenticated: POLICY_ERROR_CODES.notAuthenticated,
  forbidden: POLICY_ERROR_CODES.forbidden,
  invalidField: POLICY_ERROR_CODES.invalid,
  replay: POLICY_ERROR_CODES.replay,
  rateLimited: POLICY_ERROR_CODES.rateLimited,
};

/** 字段级 422（`data.field` 供端侧行内报错定位） */
function invalidField(field: string, reason?: string): ORPCError<string, object> {
  return sharedInvalidField(POLICY_ERROR_CODES.invalid, field, reason);
}

/** 领域错误 → 对外错误码 */
function mapPolicyError(error: unknown): unknown {
  if (error instanceof PolicyDomainError) {
    switch (error.code) {
      case "LIMIT_REACHED":
        return new ORPCError(POLICY_ERROR_CODES.limitReached, {
          message: "已达到方案数量上限",
          data: { maxPolicies: MAX_POLICIES },
        });
      case "REVISION_CONFLICT":
        return new ORPCError(POLICY_ERROR_CODES.revisionConflict, {
          message: "策略版本已变更，请重新拉取后重试",
          data: { reason: "policy_revision_conflict" },
        });
      case "ARCHIVED":
        return invalidField("policyId", "archived");
      case "NOT_FOUND":
        // 跨账号与不存在同响应，不泄露存在性（API-58 C-6 / API-11）
        return new ORPCError(POLICY_ERROR_CODES.forbidden, { message: "无权限或方案不存在" });
    }
  }
  if (error instanceof IdempotencyDomainError) {
    return new ORPCError(POLICY_ERROR_CODES.replay, { message: "同键不同体" });
  }
  return error;
}

/**
 * 解析账号主体并校验 `master`。
 *
 * @param context - oRPC 上下文
 * @returns 账号标识
 */
async function requireMaster(context: Context): Promise<string> {
  return requireMasterAccount(context, WRITE_CODES);
}

/** 读取并校验幂等键（缺失或非 UUIDv7 → 422 `EC-55`） */
function requireIdempotencyKey(headers: Headers): string {
  return sharedRequireIdempotencyKey(WRITE_CODES, headers);
}

/** 建集输入指纹（同键不同体的判定依据） */
function createFingerprint(input: { name: string; template?: string | undefined }): string {
  return JSON.stringify({ name: input.name, template: input.template ?? "default" });
}

/** 改名输入指纹 */
function renameFingerprint(input: {
  policyId: string;
  name: string;
  expectedRevision?: number | undefined;
}): string {
  return JSON.stringify({
    policyId: input.policyId,
    name: input.name,
    expectedRevision: input.expectedRevision ?? null,
  });
}

/** 策略域实现器 */
const impl = implement(policiesContract).$context<Context>().use(appAuthMiddleware);

/** 策略域路由（挂到 `internalAppRouter.policies`） */
export const policiesRouter = {
  createPolicy: impl.createPolicy.handler(async ({ input, context }) => {
    const accountId = await requireMaster(context);
    const name = normalizePolicyName(input.name);
    if (name === null) throw invalidField("name");
    if (input.template !== undefined && input.template !== "default") {
      // `copy:` 需要条目与网络策略域（P2-02/P2-04）；显式拒绝而非静默忽略
      throw invalidField("template", "template_unsupported");
    }
    const key = requireIdempotencyKey(context.headers);
    const limit = ruleQuotaLimit(await resolveEntitlementTier(accountId));
    const now = new Date();

    try {
      const result = await runIdempotent<CreateBody>({
        scope: accountId,
        endpoint: CREATE_ENDPOINT,
        key,
        requestHash: createFingerprint(input),
        run: async (client) => {
          if ((await countPolicies(accountId, client)) >= MAX_POLICIES) {
            throw new ORPCError(POLICY_ERROR_CODES.limitReached, {
              message: "已达到方案数量上限",
              data: { maxPolicies: MAX_POLICIES },
            });
          }
          takeRateLimit(
            CREATE_LIMIT,
            WRITE_CODES,
            accountId,
            context.resHeaders,
            "POLICY_WRITE_RATE_LIMITED",
          );
          const created = await createPolicy({ accountId, name, now, client });
          await writeOperationAudit({
            action: "policy.create",
            resource: "policy",
            targetId: created.policyId,
            summary: `创建防护方案 ${created.policyId}`,
            actorRole: "app-account",
            status: "success",
            metadata: { accountId },
          });
          const body: CreateBody = {
            policy: toSummary(created),
            ownerAccountId: accountId,
            role: "master",
            activePolicyId: created.policyId,
            networkPolicy: { revision: created.networkPolicyRevision },
            limits: { maxPolicies: MAX_POLICIES },
            // 条目域（P2-02）落地前自建条目恒为 0，不返回推算值
            quota: { rule: { used: 0, limit } },
          };
          return { code: "OK", body };
        },
      });
      return { ...result.body, replayed: result.replayed };
    } catch (error) {
      throw mapPolicyError(error);
    }
  }),

  renamePolicy: impl.renamePolicy.handler(async ({ input, context }) => {
    const accountId = await requireMaster(context);
    const name = normalizePolicyName(input.name);
    if (name === null) throw invalidField("name");
    const key = requireIdempotencyKey(context.headers);
    const now = new Date();

    try {
      const result = await runIdempotent<RenameBody>({
        scope: accountId,
        endpoint: RENAME_ENDPOINT,
        key,
        requestHash: renameFingerprint(input),
        run: async (client) => {
          takeRateLimit(
            RENAME_LIMIT,
            WRITE_CODES,
            accountId,
            context.resHeaders,
            "POLICY_WRITE_RATE_LIMITED",
          );
          const { record, previousName } = await renamePolicy({
            policyId: input.policyId,
            accountId,
            name,
            now,
            client,
            ...(input.expectedRevision === undefined
              ? {}
              : { expectedRevision: input.expectedRevision }),
          });
          await writeOperationAudit({
            action: "policy.rename",
            resource: "policy",
            targetId: record.policyId,
            summary: `方案改名 ${record.policyId}`,
            actorRole: "app-account",
            status: "success",
            metadata: { accountId, policyRevision: record.policyRevision },
          });
          const body: RenameBody = {
            policy: toSummary(record),
            previousName,
            policyRevision: record.policyRevision,
            updatedAt: record.updatedAt.toISOString(),
          };
          return { code: "OK", body };
        },
      });
      return { ...result.body, replayed: result.replayed };
    } catch (error) {
      throw mapPolicyError(error);
    }
  }),
  ...snapshotProcedures,
  ...applyProcedures,
};
