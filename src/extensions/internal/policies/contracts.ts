/**
 * 策略域 App REST 契约（P2-01：建集 / 改名）。
 *
 * 依据：APP `03_防护方案与策略对象.md` API-58（建集）与 API-11（改名），
 * 以及 `docs/requirements/app-v2-api-integration-plan.md` C-22/C-23。
 * 路径自带 `/api/v1` 前缀（D-4），与 rule-data / devices 域同口径。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { APPLY_ERROR_CODES, applyContract } from "@/extensions/internal/policies/apply-contracts";
import "@orpc/openapi/extensions/route";

import { snapshotContract } from "@/extensions/internal/policies/snapshot-contracts";

import { SECURITY_APP_JWT } from "../rule-data/openapi-base";

/**
 * 策略域错误码（复用冻结目录，不自造码）。
 *
 * `EC-03` 401（无凭证）/ `EC-29` 403（member、子设备、跨账号）/
 * `EC-55` 422（字段非法、缺幂等键、归档集写入）/ `EC-72` 403（方案数上限）/
 * `EC-82` 409（`expectedRevision` 冲突）/ `EC-98` 409（同键不同体）/
 * `RATE_LIMITED` 429（仓内既有频控约定）。
 */
export const POLICY_ERROR_CODES = {
  notAuthenticated: "EC-03",
  forbidden: "EC-29",
  invalid: "EC-55",
  limitReached: "EC-72",
  revisionConflict: "EC-82",
  replay: "EC-98",
  rateLimited: "RATE_LIMITED",
} as const;

/** 域错误码 → 对外消息 */
export const policyErrors = {
  [POLICY_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [POLICY_ERROR_CODES.forbidden]: { message: "无权限或方案不属于当前账号" },
  [POLICY_ERROR_CODES.invalid]: { message: "字段校验失败" },
  [POLICY_ERROR_CODES.limitReached]: { message: "已达到方案数量上限" },
  [POLICY_ERROR_CODES.revisionConflict]: { message: "策略版本已变更，请重新拉取后重试" },
  [POLICY_ERROR_CODES.replay]: { message: "同键不同体，请更换 Idempotency-Key" },
  [POLICY_ERROR_CODES.rateLimited]: { message: "触发限流" },
} as const;

/** 域错误码 → HTTP 状态（挂载点与 spec 生成器合并进 `errorStatusMap`） */
export const POLICY_ERROR_STATUS_MAP = {
  [POLICY_ERROR_CODES.notAuthenticated]: 401,
  [POLICY_ERROR_CODES.forbidden]: 403,
  [POLICY_ERROR_CODES.invalid]: 422,
  [POLICY_ERROR_CODES.limitReached]: 403,
  [POLICY_ERROR_CODES.revisionConflict]: 409,
  [POLICY_ERROR_CODES.replay]: 409,
  [POLICY_ERROR_CODES.rateLimited]: 429,
  // 应用回执（API-69）新增码；与策略域重叠的码保留上方取值（一致性见 apply-contracts 单测）
  [APPLY_ERROR_CODES.tokenExpired]: 401,
  [APPLY_ERROR_CODES.missingField]: 400,
  [APPLY_ERROR_CODES.clockSkew]: 422,
  [APPLY_ERROR_CODES.unavailable]: 503,
} as const;

/** 账号通道（better-auth JWT） */
function appJwtSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_APP_JWT]: [] }] };
}

/** 方案摘要（`policy` 字段，不含任何规则内容） */
const policySummarySchema = z.strictObject({
  /** `pp_` + 26 位 Crockford ULID */
  policyId: z.string(),
  /** 展示名（1~30 字符） */
  name: z.string(),
  /** `active` / `archived` */
  status: z.enum(["active", "archived"]),
  /** 策略对象版本（单调递增） */
  policyRevision: z.int().nonnegative(),
  /** 条目版本（与 `policyRevision` 独立） */
  entriesRevision: z.int().nonnegative(),
  /** 合并规范版本 */
  mergeSpecVersion: z.string(),
  /** 创建时间（RFC3339） */
  createdAt: z.string(),
  /** 最后更新时间（RFC3339） */
  updatedAt: z.string(),
});

/** 策略域契约 */
export const policiesContract = {
  createPolicy: oc
    .route({
      method: "POST",
      path: "/api/v1/policies",
      successStatus: 201,
      summary: "创建防护方案（APP API-58）",
      description:
        "仅账号令牌 + master 可建集；`Idempotency-Key` 必填（UUIDv7，作用域 accountId+endpoint+key，24h 重放返回同一 policyId），同键不同体 409 EC-98。MVP 一账号 1 个非归档方案，第 2 个 403 EC-72（`data.maxPolicies=1`）。`quota.rule.limit` 取档位冻结常量（权益源接入前为 free 档），`quota.rule.used` 为自建条目实际计数。",
      tags: ["policies"],
      spec: appJwtSpec,
    })
    .input(
      z.strictObject({
        /** 展示名（1~30 字符，去首尾空白后非空） */
        name: z.string().min(1).max(120),
        /** 模板（`default`；`copy:` 复制条目与网络策略，P2-02 起可用） */
        template: z.string().min(1).max(64).optional(),
      }),
    )
    .output(
      z.strictObject({
        /** 方案摘要 */
        policy: policySummarySchema,
        /** 账号对外标识 */
        ownerAccountId: z.string(),
        /** 当前角色（建集者恒为 master） */
        role: z.literal("master"),
        /** 当前方案（建集后即为本方案） */
        activePolicyId: z.string(),
        /** 网络策略摘要（仅版本） */
        networkPolicy: z.strictObject({ revision: z.int().nonnegative() }),
        /** 上限常量 */
        limits: z.strictObject({ maxPolicies: z.int().positive() }),
        /** 自建条目额度 */
        quota: z.strictObject({
          rule: z.strictObject({ used: z.int().nonnegative(), limit: z.int().positive() }),
        }),
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
      }),
    )
    .errors(policyErrors),

  renamePolicy: oc
    .route({
      method: "PATCH",
      path: "/api/v1/policies/{policyId}",
      successStatus: 200,
      summary: "方案改名（APP API-11）",
      description:
        "仅账号令牌 + master；`name` 1~30 字符（去首尾空白、禁控制字符）。改名属策略对象变更，`policyRevision + 1`。带 `expectedRevision` 时走 CAS，冲突 409 EC-82（`data.reason=policy_revision_conflict`）；归档集 409 EC-55（`data.reason=archived`）。`Idempotency-Key` 必填，同键重放返回首次结果且 `replayed=true`（不再 +1）。",
      tags: ["policies"],
      spec: appJwtSpec,
    })
    .input(
      z.strictObject({
        /** 目标方案 */
        policyId: z.string().min(1).max(64),
        /** 新名称（1~30 字符） */
        name: z.string().min(1).max(120),
        /** 期望版本（传入则 CAS） */
        expectedRevision: z.int().nonnegative().optional(),
      }),
    )
    .output(
      z.strictObject({
        /** 方案摘要（已含新版本） */
        policy: policySummarySchema,
        /** 旧名称 */
        previousName: z.string(),
        /** 新版本 */
        policyRevision: z.int().positive(),
        /** 更新时间（RFC3339） */
        updatedAt: z.string(),
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
      }),
    )
    .errors(policyErrors),
  ...snapshotContract,
  ...applyContract,
};
