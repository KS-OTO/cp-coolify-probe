/**
 * 策略应用回执契约（P2-07 / APP API-69）。
 *
 * 路径 `POST /api/v1/policies/{policyId}/policy/apply-report`，**仅设备令牌**。
 * 只记录端上应用结果，不触发服务端回滚、不改策略对象、不改 `policyRevision`
 * （`api_req/03_防护方案与策略对象.md:792-839`）。
 *
 * 语义校验（枚举、数值范围、时钟偏移）在处理器内完成，以返回精确的
 * `EC-55` / `EC-54` / `EC-36`；schema 层只做类型收窄，避免把业务错误降级为 `BAD_REQUEST`。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { deviceTokenSpec } from "@/extensions/internal/policies/device-token-spec";

/** 错误码 */
export const APPLY_ERROR_CODES = {
  notAuthenticated: "EC-03",
  tokenExpired: "EC-04",
  forbidden: "EC-29",
  missingField: "EC-54",
  invalidField: "EC-55",
  clockSkew: "EC-36",
  conflict: "EC-82",
  unavailable: "EC-901",
  rateLimited: "RATE_LIMITED",
} as const;

/** 错误定义 */
export const applyErrors = {
  [APPLY_ERROR_CODES.notAuthenticated]: {
    status: 401,
    message: "未登录",
    description: "缺少设备令牌（账号令牌无设备上下文，不可上报）",
  },
  [APPLY_ERROR_CODES.tokenExpired]: {
    status: 401,
    message: "设备令牌已过期",
    description: "令牌过期或已吊销，需重新激活",
  },
  [APPLY_ERROR_CODES.forbidden]: {
    status: 403,
    message: "无权限访问该策略",
    description: "跨集或设备未加入本集",
  },
  [APPLY_ERROR_CODES.missingField]: {
    status: 400,
    message: "缺少安全字段",
    description:
      "`rejected`/`failed`/`rolled_back` 必须携带 `errorCode`（目录为 400，APP 册写 422，见 `#64`）",
  },
  [APPLY_ERROR_CODES.invalidField]: {
    status: 422,
    message: "参数不合法",
    description: "`result` 枚举、`durationMs`/`conflictCount` 范围或 `appliedAt` 格式非法",
  },
  [APPLY_ERROR_CODES.clockSkew]: {
    status: 422,
    message: "客户端时间偏移过大",
    description: "`appliedAt` 晚于服务端时间 5 分钟以上",
  },
  [APPLY_ERROR_CODES.conflict]: {
    status: 409,
    message: "端上版本与服务端不一致",
    description: "`policyRevision` 或 `etag` 与服务端当前版本不匹配（`policy_revision_conflict`）",
  },
  [APPLY_ERROR_CODES.unavailable]: {
    status: 503,
    message: "服务暂不可用",
    description: "回执落库失败（依赖不可用），可重试",
  },
  [APPLY_ERROR_CODES.rateLimited]: {
    status: 429,
    message: "请求过于频繁",
    description: "超过 6 次/分钟/设备",
  },
} as const;

/** 回执输出 */
const applyReportSchema = z
  .object({
    accepted: z.boolean().describe("是否受理（重复上报亦为 true）"),
    replayed: z.boolean().describe("是否覆盖既有回执"),
    serverRevision: z.number().int().describe("服务端当前策略版本（与 API-68 同源）"),
    nextCheckAfterSeconds: z.number().int().describe("建议下次同步间隔（60~3600）"),
  })
  .describe("策略应用回执结果");

/** 策略应用回执契约 */
export const applyContract = {
  reportPolicyApply: oc
    .route({
      method: "POST",
      path: "/api/v1/policies/{policyId}/policy/apply-report",
      summary: "上报策略应用结果",
      description: [
        "设备令牌专用。只记录端上应用结果（成功、拒绝、失败、回滚），不触发服务端回滚、不改策略对象、不改 `policyRevision`。",
        "不接受规则内容、错误堆栈、域名；`errorCode` 只接受本套 EC 或客户端本地码。",
        "",
        "业务规则：",
        "- `policyRevision` 或 `etag` 与服务端当前版本不匹配 → 409 `EC-82` + `data.reason=policy_revision_conflict`",
        "- `rejected`/`failed`/`rolled_back` 缺 `errorCode` → 400 `EC-54`",
        "- `appliedAt` 晚于服务端 5 分钟 → 422 `EC-36`",
        "- 枚举或数值非法 → 422 `EC-55`",
        "- 同设备同版本重复上报 → 200 + `replayed=true`（最后一次覆盖）",
        "- 6 次/分钟/设备 → 429 `RATE_LIMITED`",
      ].join("\n"),
      tags: ["policies"],
      successStatus: 200,
      spec: deviceTokenSpec,
    })
    .input(
      z.object({
        policyId: z.string().min(1).describe("本机所属集"),
        policyRevision: z.number().int().describe("端上应用的策略版本"),
        etag: z.string().min(1).describe("端上应用的 `ETag`，须与版本匹配"),
        result: z.string().describe("四态：`applied`/`rejected`/`failed`/`rolled_back`"),
        errorCode: z.string().optional().describe("失败/拒绝/回滚原因码（`applied` 时省略）"),
        appliedAt: z.string().describe("端侧应用时刻（ISO 8601）"),
        durationMs: z.number().int().describe("端侧应用耗时（0~120000 毫秒）"),
        conflictCount: z.number().int().describe("端侧冲突计数（≥0）"),
      }),
    )
    .output(applyReportSchema)
    .errors(applyErrors),
} as const;

/** 频控上限（次/分钟/设备） */
export const APPLY_REPORT_RATE_LIMIT = 6;

/** 错误码 → HTTP 状态（挂载点与 OpenAPI 共用） */
export const APPLY_ERROR_STATUS_MAP = {
  [APPLY_ERROR_CODES.notAuthenticated]: 401,
  [APPLY_ERROR_CODES.tokenExpired]: 401,
  [APPLY_ERROR_CODES.forbidden]: 403,
  [APPLY_ERROR_CODES.missingField]: 400,
  [APPLY_ERROR_CODES.invalidField]: 422,
  [APPLY_ERROR_CODES.clockSkew]: 422,
  [APPLY_ERROR_CODES.conflict]: 409,
  [APPLY_ERROR_CODES.unavailable]: 503,
  [APPLY_ERROR_CODES.rateLimited]: 429,
} as const;

/** 建议下次同步间隔（秒） */
export const APPLY_REPORT_NEXT_CHECK_SECONDS = 300;

/** 端侧应用时刻允许领先服务端的最大值（毫秒） */
export const APPLY_CLOCK_SKEW_MS = 5 * 60 * 1000;

/** `durationMs` 上限 */
export const APPLY_DURATION_MAX_MS = 120_000;
