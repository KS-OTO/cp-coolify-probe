/**
 * 统计域 App REST 契约（P3-01：API-71 上行边界 / API-72 聚合上传）。
 *
 * 依据：APP `04_统计与隐私.md` §2（API-71）、§3（API-72）；`tasks/plan.md` P3-01、P3-02。
 * 路径自带 `/api/v1` 前缀，错误码直接复用 `errors.yaml` 冻结条目（C-02 禁新造码）。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/**
 * 统计域错误码。
 *
 * `EC-05`（429 `RATE-LIMITED`）在 APP 册为频控码，仓内统一用 `RATE_LIMITED`
 * （既有 429 约定，见 C-02 备注），HTTP 状态一致。
 */
export const STATS_ERROR_CODES = {
  notAuthenticated: "EC-03",
  unauthorized: "EC-04",
  forbidden: "EC-29",
  consentRequired: "EC-67",
  malformed: "EC-54",
  bucketInvalid: "EC-68",
  rangeInvalid: "EC-77",
  tooLarge: "EC-76",
  replay: "EC-98",
  paramInvalid: "EC-55",
  purgeFailed: "EC-94",
  purgeInProgress: "EC-78",
  upgradeRequired: "EC-69",
  maintenance: "EC-44",
  rateLimited: "RATE_LIMITED",
  unavailable: "EC-901",
} as const;

/** 域错误码 → 对外消息 */
export const statsErrors = {
  [STATS_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [STATS_ERROR_CODES.unauthorized]: { message: "令牌无效或已过期" },
  [STATS_ERROR_CODES.forbidden]: { message: "账号令牌不可代传设备统计，或越权" },
  [STATS_ERROR_CODES.consentRequired]: { message: "未同意、已撤回或同意纪元落后，停止上传" },
  [STATS_ERROR_CODES.malformed]: { message: "缺少必填字段" },
  [STATS_ERROR_CODES.bucketInvalid]: { message: "聚合体字段非法（维度码、求和、桶宽、禁止字段）" },
  [STATS_ERROR_CODES.rangeInvalid]: { message: "周期未对齐、跨客户端日、跨度超限或超出保留窗口" },
  [STATS_ERROR_CODES.tooLarge]: { message: "请求体超过 2 MiB，请截断后重发" },
  [STATS_ERROR_CODES.replay]: { message: "同键不同载荷" },
  [STATS_ERROR_CODES.paramInvalid]: { message: "查询参数非法（枚举、limit、维度码或日期）" },
  [STATS_ERROR_CODES.purgeFailed]: { message: "删除任务重试失败，请稍后再试" },
  [STATS_ERROR_CODES.purgeInProgress]: { message: "删除桶进行中，请等待 purgeEta 后重试" },
  [STATS_ERROR_CODES.upgradeRequired]: { message: "客户端版本过低，需先升级" },
  [STATS_ERROR_CODES.maintenance]: { message: "服务维护中" },
  [STATS_ERROR_CODES.rateLimited]: { message: "触发限流" },
  [STATS_ERROR_CODES.unavailable]: { message: "服务暂不可用" },
} as const;

/** 域错误码 → HTTP 状态（挂载点与 spec 生成器合并进 `errorStatusMap`） */
export const STATS_ERROR_STATUS_MAP = {
  [STATS_ERROR_CODES.notAuthenticated]: 401,
  [STATS_ERROR_CODES.unauthorized]: 401,
  [STATS_ERROR_CODES.forbidden]: 403,
  [STATS_ERROR_CODES.consentRequired]: 403,
  [STATS_ERROR_CODES.malformed]: 400,
  [STATS_ERROR_CODES.bucketInvalid]: 422,
  [STATS_ERROR_CODES.paramInvalid]: 422,
  [STATS_ERROR_CODES.rangeInvalid]: 422,
  [STATS_ERROR_CODES.tooLarge]: 413,
  [STATS_ERROR_CODES.replay]: 409,
  [STATS_ERROR_CODES.purgeInProgress]: 409,
  [STATS_ERROR_CODES.upgradeRequired]: 426,
  [STATS_ERROR_CODES.maintenance]: 503,
  [STATS_ERROR_CODES.rateLimited]: 429,
  [STATS_ERROR_CODES.unavailable]: 503,
  [STATS_ERROR_CODES.purgeFailed]: 503,
} as const;

/** 设备通道（不透明设备令牌） */
function deviceTokenSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_DEVICE_TOKEN]: [] }] };
}

/** 上行边界响应（API-71 `data`） */
const logUplinkSchema = z.object({
  rawLogUplink: z.literal(false),
  aggregateUplink: z.literal(true),
  allowedAggregateFields: z.array(z.string()),
  forbiddenFields: z.array(z.string()),
  retentionOptions: z.array(z.string()),
  defaultRetention: z.string(),
  domainKAnonymity: z.number().int(),
  uploadLimits: z.object({
    maxBytes: z.number().int(),
    maxDomains: z.number().int(),
    maxIps: z.number().int(),
    maxPeriodHours: z.number().int(),
    bucketMinutes: z.number().int(),
  }),
  statsPolicyVersion: z.string(),
  statsConsentVersion: z.string(),
});

/** 统计域契约 */
export const statsContract = {
  logUplink: oc
    .route({
      method: "GET",
      path: "/api/v1/privacy/log-uplink",
      successStatus: 200,
      summary: "日志上行边界声明（API-71，C-28）",
      description:
        "设备通道（Bearer dst_ 令牌，含未 claim 的匿名设备）。返回服务端当前生效的上传白名单（13 项）、禁止字段（14 项）、原始日志保留四档、匿名门槛 3 与上传上限五项，是端上唯一允许引用的合规陈述来源。恒值 `rawLogUplink=false` / `aggregateUplink=true`；只读、无副作用、不改变同意状态。查询参数仅接受 `locale`（其他忽略不报错，缺省 zh-CN 回落）。限流 60 次/分钟/设备（429 `RATE_LIMITED`，`data.code=LOG_UPLINK_RATE_LIMITED`）。",
      tags: ["stats"],
      spec: deviceTokenSpec,
    })
    .input(
      z
        .object({
          locale: z.string().min(2).max(35).optional(),
        })
        .optional(),
    )
    .output(logUplinkSchema)
    .errors(statsErrors),

  uploadAggregate: oc
    .route({
      method: "POST",
      path: "/api/v1/stats/aggregate",
      successStatus: 200,
      summary: "聚合统计上传（API-72，C-28/C-29）",
      description:
        "设备通道 + 同意纪元匹配：令牌 `consentEpoch` 必须等于 `stats_consents` 当前纪元且状态 `granted`，否则 403 `EC-67`（`data.consentedDeviceCount` + `data.reason`）。载荷是**单周期封闭聚合体**（13 项白名单，`dimensions` 五段），多一个字段整包 422 `EC-68`，缺必填 400 `EC-54`；周期未整 5 分钟对齐 / 跨客户端日 / 跨度 >24h / 超 30 天窗口 一律 422 `EC-77`；体积 >2 MiB → 413 `EC-76`（带 `bytes`/`maxBytes`/`domainCount`/`ipCount`）。幂等键为 `deviceId+periodStart+periodEnd`，窗口 24h：同键同体重传整批覆盖、返回 `duplicates=1`，同键异体 409 `EC-98`。限流 12 次/分钟/设备（429 `RATE_LIMITED`，`data.code=STATS_UPLOAD_RATE_LIMITED`）。上传体不含原始日志与客户端地址，落库只存聚合计数。",
      tags: ["stats"],
      spec: deviceTokenSpec,
    })
    .input(z.object({}).catchall(z.unknown()))
    .output(
      z.object({
        accepted: z.literal(true),
        acceptedDomains: z.number().int(),
        acceptedIps: z.number().int(),
        duplicates: z.number().int(),
        serverRetentionDays: z.number().int(),
        nextEligibleAt: z.string(),
      }),
    )
    .errors(statsErrors),
} as const;
