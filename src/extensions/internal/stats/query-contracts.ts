/**
 * 统计查询与删桶契约（P3-02：API-73 `GET /api/v1/stats/aggregate`、API-74 `DELETE` 同名）。
 *
 * 依据：APP `04_统计与隐私.md` §4（API-73，:421-548）、§5（API-74，:549-700）。
 * 双通道：设备令牌 + 账号 JWT（`deviceOrAccountAuthMiddleware`）。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/** 双通道安全方案（设备令牌 + 账号 JWT） */
function dualAuthSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return {
    ...current,
    security: [{ [SECURITY_DEVICE_TOKEN]: [] }, { [SECURITY_APP_JWT]: [] }],
  };
}

/** 查询视角 */
export const STATS_QUERY_SCOPES = ["device", "policy", "account"] as const;

/** 删除范围 */
export const STATS_PURGE_SCOPES = ["device", "account"] as const;

/** 明细抑制原因（`not_instrumented` 为 CP 侧扩展，见集成方案 CP 临时口径） */
export const SUPPRESSED_REASONS = ["policyScope", "kAnonymity", "not_instrumented"] as const;

/** 汇总项 */
const summarySchema = z.object({
  totalQueries: z.number().int().nonnegative(),
  resolvedDomains: z.number().int().nonnegative().nullable(),
  blockedDomains: z.number().int().nonnegative().nullable(),
  blockedQueries: z.number().int().nonnegative(),
  p50: z.number().int().nonnegative().nullable(),
  p95: z.number().int().nonnegative().nullable(),
  p50Hist: z.array(z.number().int().nonnegative()),
  histBucketWidth: z.enum(["1h", "1d"]),
  encryptedShare: z.number().min(0).max(1),
  gafamQueries: z.number().int().nonnegative().nullable(),
  dnssecQueries: z.null(),
});

/** 维度明细项 */
const itemSchema = z.object({
  key: z.string(),
  count: z.number().int().nonnegative(),
  share: z.number().min(0).max(1),
});

/** 查询响应 */
const queryOutputSchema = z.object({
  scope: z.enum(STATS_QUERY_SCOPES),
  dimension: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  summary: summarySchema,
  items: z.array(itemSchema),
  suppressedReason: z.enum(SUPPRESSED_REASONS).nullable(),
  sampleInsufficient: z.literal(false),
  consentedDeviceCount: z.number().int().nonnegative(),
  deviceCount: z.number().int().nonnegative(),
  histBasis: z.literal("utc_hour"),
  domainKAnonymity: z.literal(3),
  classificationVersion: z.string().nullable(),
  purgeEta: z.string().nullable(),
});

/** 删除响应 */
const purgeOutputSchema = z.object({
  deletedBuckets: z.number().int().nonnegative(),
  purgeJobId: z.string(),
  effectiveAt: z.string(),
  alreadyPurged: z.boolean(),
});

/** 查询输入（querystring） */
const queryInputSchema = z.object({
  scope: z.enum(STATS_QUERY_SCOPES),
  deviceId: z.string().min(1).max(64).optional(),
  policyId: z.string().min(1).max(64).optional(),
  periodStart: z.string().min(20).max(40),
  periodEnd: z.string().min(20).max(40),
  dimension: z.string().min(3).max(3).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

/** 删除输入（querystring） */
const purgeInputSchema = z.object({
  scope: z.enum(STATS_PURGE_SCOPES),
  deviceId: z.string().min(1).max(64).optional(),
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .optional(),
  tzOffsetMinutes: z.coerce.number().int().min(-720).max(840).optional(),
});

/** 统计查询与删桶契约 */
export const statsQueryContract = {
  queryAggregate: oc
    .route({
      method: "GET",
      path: "/api/v1/stats/aggregate",
      successStatus: 200,
      summary: "聚合统计查询（API-73，C-31）",
      description:
        "双通道（设备令牌 / 账号 JWT）。`scope=device` 省略 `deviceId` 取令牌设备，主控查他机须属本账号（否则 403 `EC-29`，不区分不存在与无权限）；`scope=policy` 必带 `policyId`（缺 400 `EC-54`）；`scope=account` 仅账号令牌。区间须整 5 分钟对齐、跨度 ≤30 天且不早于保留窗口（422 `EC-77`）；`dimension` 取 d01~d11（缺省 d01，未知 422 `EC-55`），`limit` 1~50（缺省 10）。域名/IP 类维度（d01~d03）在账号级需 ≥3 台已同意设备，否则 403 `EC-67`（`data` 只含 `consentedDeviceCount`/`domainKAnonymity`/`reason`，不含域名）；防护方案级域名维度回 200 但 `items` 为空、`suppressedReason=policyScope`。查询侧按跨度重建直方图槽宽（≤48h→`1h`≤48 槽，>48h→`1d`≤30 槽），求和恒等于 `totalQueries`。删除进行中 409 `EC-78` + `purgeEta`。`p50`/`p95`/`blockedDomains`/`gafamQueries` 在上行字段中无来源，如实返回 `null`。限流 30 次/分钟。",
      tags: ["stats"],
      spec: dualAuthSpec,
    })
    .input(queryInputSchema)
    .output(queryOutputSchema),

  purgeAggregate: oc
    .route({
      method: "DELETE",
      path: "/api/v1/stats/aggregate",
      successStatus: 200,
      summary: "删除聚合桶（API-74，C-45）",
      description:
        "双通道。`scope=device` 删该设备在全部方案的贡献行（缺省本机；主控删他机须显式传 `deviceId` 且属本账号，否则 403 `EC-29`）；`scope=account` 仅主控（子设备/游客 403/401）。`day` 为 `YYYY-MM-DD`（`tzOffsetMinutes` 决定解释时区；不传则按字符串匹配所有行，属安全侧多删），缺省删全部保留期。删除同步执行并把 `effectiveAt` 作为可见性窗口：窗口内查询与上传回 409 `EC-78` + `purgeEta`，窗口后自然为空。幂等键 `accountId+scope+deviceId+day`（24h）：重复调用返回同一 `purgeJobId` 与 `effectiveAt` 且 `alreadyPurged=true`。`day` 早于保留窗口回 200 + `alreadyPurged=true`；晚于当前客户端日 422 `EC-55`。三次重试失败 503 `EC-94`。限流 3 次/分钟/账号。不删除本机原始日志、不改变同意状态、不删除设备或账号。",
      tags: ["stats"],
      spec: dualAuthSpec,
    })
    .input(purgeInputSchema)
    .output(purgeOutputSchema),
};
