/**
 * 诊断域 App REST 契约（P3-03：APP API-79 诊断包上传）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md` §3（`:186-231`）；`tasks/plan.md` P3-03。
 * 路径自带 `/api/v1` 前缀，错误码复用 `errors.yaml` 冻结条目（C-02 禁新造码）。
 *
 * @remarks
 * `EC-76` 只表示体积超界（413）。「完整性核验失败」在 `#64`（APP 2026-11-21 裁定
 * 「一个 EC 只对应一个 HTTP 状态」）后拆到 **`409 EC-904 PAYLOAD-INTEGRITY-FAILED`**；
 * 上传凭证过期走 **`410 EC-903 UPLOAD-CREDENTIAL-EXPIRED`**。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { DIAGNOSTIC_BUNDLE_STATUSES } from "@/lib/contract/diagnostics";

import { SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/** 诊断域错误码 */
export const DIAGNOSTICS_ERROR_CODES = {
  notAuthenticated: "EC-03",
  unauthorized: "EC-04",
  disabled: "EC-89",
  malformed: "EC-54",
  paramInvalid: "EC-55",
  tooLarge: "EC-76",
  /** `#64` 一码一状态：体积超界 413，完整性不符单列 409 */
  integrityFailed: "EC-904",
  /** `#64`：凭证/自救码过期用 410，与「值非法」422 分离 */
  credentialExpired: "EC-903",
  rateLimited: "RATE_LIMITED",
  /** 客户端版本低于最低支持版本（426，`EC-69`，与 stats/network 同码） */
  upgradeRequired: "EC-69",
  unavailable: "EC-901",
} as const;

/** 域错误码 → 对外消息 */
export const diagnosticsErrors = {
  [DIAGNOSTICS_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [DIAGNOSTICS_ERROR_CODES.unauthorized]: { message: "令牌无效、已过期或非设备令牌" },
  [DIAGNOSTICS_ERROR_CODES.disabled]: { message: "诊断上传通道已关闭，请改用本地导出并分享" },
  [DIAGNOSTICS_ERROR_CODES.malformed]: { message: "缺少必填字段" },
  [DIAGNOSTICS_ERROR_CODES.paramInvalid]: { message: "摘要、自检结果或包版本非法" },
  [DIAGNOSTICS_ERROR_CODES.tooLarge]: { message: "诊断包超过大小上限" },
  [DIAGNOSTICS_ERROR_CODES.integrityFailed]: { message: "诊断包完整性核验失败，请重新生成后上传" },
  [DIAGNOSTICS_ERROR_CODES.credentialExpired]: { message: "上传凭证已过期，请重新获取后上传" },
  [DIAGNOSTICS_ERROR_CODES.upgradeRequired]: { message: "客户端版本过低，需先升级" },
  [DIAGNOSTICS_ERROR_CODES.rateLimited]: { message: "触发限流" },
  [DIAGNOSTICS_ERROR_CODES.unavailable]: { message: "服务暂不可用" },
} as const;

/** 域错误码 → HTTP 状态（挂载点与 spec 生成器合并进 `errorStatusMap`） */
export const DIAGNOSTICS_ERROR_STATUS_MAP = {
  [DIAGNOSTICS_ERROR_CODES.notAuthenticated]: 401,
  [DIAGNOSTICS_ERROR_CODES.unauthorized]: 401,
  [DIAGNOSTICS_ERROR_CODES.disabled]: 404,
  [DIAGNOSTICS_ERROR_CODES.malformed]: 400,
  [DIAGNOSTICS_ERROR_CODES.paramInvalid]: 422,
  [DIAGNOSTICS_ERROR_CODES.tooLarge]: 413,
  [DIAGNOSTICS_ERROR_CODES.integrityFailed]: 409,
  [DIAGNOSTICS_ERROR_CODES.credentialExpired]: 410,
  [DIAGNOSTICS_ERROR_CODES.upgradeRequired]: 426,
  [DIAGNOSTICS_ERROR_CODES.rateLimited]: 429,
  [DIAGNOSTICS_ERROR_CODES.unavailable]: 503,
} as const;

/** 设备通道（不透明设备令牌） */
function deviceTokenSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_DEVICE_TOKEN]: [] }] };
}

/** 直传表单（S3 POST policy；`content-length-range` 由存储端强制） */
const uploadSchema = z.object({
  method: z.literal("post_policy"),
  url: z.string(),
  fields: z.record(z.string(), z.string()),
  maxBytes: z.number().int(),
  expiresAt: z.string(),
});
/** 上传响应（API-79 `data`） */
export const bundleOutputSchema = z.object({
  uploadEnabled: z.boolean(),
  shareOnly: z.boolean(),
  uploadId: z.string().optional(),
  status: z.enum(DIAGNOSTIC_BUNDLE_STATUSES).optional(),
  upload: uploadSchema.optional(),
  storageUrl: z.string().nullable().optional(),
  expiresAt: z.string().optional(),
  warnings: z.array(z.string()).optional(),
  replayed: z.boolean().optional(),
});

/** 上传响应类型（处理器返回值必须与之逐字段匹配） */
export type DiagnosticsUploadResponse = z.infer<typeof bundleOutputSchema>;

/** 诊断域契约 */
export const diagnosticsContract = {
  uploadBundle: oc
    .route({
      method: "POST",
      path: "/api/v1/diagnostics/bundles",
      successStatus: 200,
      summary: "诊断包上传（API-79，C-51）",
      description:
        '设备通道（`dst_` 令牌；桌面 A′ 401 `EC-03`）。通道默认关闭：关闭时在读取请求体前直接 404 `EC-89`（不得回 501），端侧按「通道关闭」处理并改用本地导出分享；开启后只接受脱敏包元数据（`bundleSha256` 64 位小写十六进制、`sizeBytes` ≤20 MiB、`includesLogs` 布尔必填、`sensitiveScan{state,scannerVersion,findingCount}`），包内容按响应的 S3 POST policy 直传（`upload.url` 15 分钟、单对象，`content-length-range` 由存储端强制），请求体不得内联包内容。幂等键 `deviceId+bundleSha256`、窗口 7 天：同键返回同一 `uploadId` 并在回放时同步核验对象（大小与 `sha256`，不符则删对象标记 `rejected`）；`storageUrl` 仅在 `status=available` 时返回（24 小时只读签名）。限流 1 次/分钟/设备（429 `RATE_LIMITED`，`data.code=DIAGNOSTICS_UPLOAD_RATE_LIMITED`）；`skipped` 且 `includesLogs=true` 允许上传并回 `warnings:["scan_skipped"]`。',
      tags: ["diagnostics"],
      spec: deviceTokenSpec,
    })
    .input(z.object({}).catchall(z.unknown()))
    .output(bundleOutputSchema)
    .errors(diagnosticsErrors),
};

/** 端侧自检的文档化形态（仅用于 OpenAPI 组件，不注册为端点） */
