/**
 * 反馈域 App REST 契约（P3-04：APP API-48）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md:645-698`；`tasks/plan.md` P3-04。
 * 路径取 APP 册原文 `/v1/feedback`，挂载处补 `/api` 前缀。
 *
 * @remarks
 * `EC-47`（生成诊断包需单独同意）由端侧在打包前完成：CP 侧只有诊断通道开关，
 * 没有「诊断同意」的服务端状态可判，故本域不声明该码（差异入册集成方案 §7.20）。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/** 反馈域错误码 */
export const FEEDBACK_ERROR_CODES = {
  notAuthenticated: "EC-03",
  forbidden: "EC-29",
  malformed: "EC-54",
  paramInvalid: "EC-55",
  rateLimited: "RATE_LIMITED",
  dailyLimited: "EC-62",
  unavailable: "EC-901",
} as const;

/** 域错误码 → 对外消息 */
export const feedbackErrors = {
  [FEEDBACK_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [FEEDBACK_ERROR_CODES.forbidden]: { message: "令牌缺少设备声明或角色不符" },
  [FEEDBACK_ERROR_CODES.malformed]: { message: "缺少必填字段" },
  [FEEDBACK_ERROR_CODES.paramInvalid]: { message: "字段值非法" },
  [FEEDBACK_ERROR_CODES.rateLimited]: { message: "提交过于频繁，请稍后重试" },
  [FEEDBACK_ERROR_CODES.dailyLimited]: { message: "今日反馈次数已用完，请明日再试" },
  [FEEDBACK_ERROR_CODES.unavailable]: { message: "服务暂不可用" },
} as const;

/** 域错误码 → HTTP 状态 */
export const FEEDBACK_ERROR_STATUS_MAP = {
  [FEEDBACK_ERROR_CODES.notAuthenticated]: 401,
  [FEEDBACK_ERROR_CODES.forbidden]: 403,
  [FEEDBACK_ERROR_CODES.malformed]: 400,
  [FEEDBACK_ERROR_CODES.paramInvalid]: 422,
  [FEEDBACK_ERROR_CODES.rateLimited]: 429,
  [FEEDBACK_ERROR_CODES.dailyLimited]: 429,
  [FEEDBACK_ERROR_CODES.unavailable]: 503,
} as const;

/** 双通道安全方案（设备令牌 + 账号 JWT） */
function dualAuthSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return {
    ...current,
    security: [{ [SECURITY_DEVICE_TOKEN]: [] }, { [SECURITY_APP_JWT]: [] }],
  };
}

/** 输入（结构放宽，逐字段语义由 `validateFeedbackRequest` 判定并区分 400/422） */
const submitInputSchema = z.object({
  clientFeedbackId: z.string(),
  category: z.string(),
  content: z.string(),
  contactEmail: z.string().optional(),
  page: z.string().optional(),
  includeDiagnostics: z.boolean().optional(),
  diagnosticBundleId: z.string().optional(),
  traceId: z.string().optional(),
  appVersion: z.string(),
  os: z.string(),
  locale: z.string(),
});

/** 输出 */
const submitOutputSchema = z.object({
  feedbackId: z.string(),
  status: z.literal("received"),
  createdAt: z.string(),
  diagnosticsIncluded: z.boolean(),
  replayed: z.boolean(),
});

/** 反馈域契约 */
export const feedbackContract = {
  submitFeedback: oc
    .route({
      method: "POST",
      path: "/api/v1/feedback",
      successStatus: 200,
      summary: "提交反馈（API-48）",
      description:
        "双通道（设备令牌 / 账号 JWT）。`clientFeedbackId` 为端侧 UUIDv7 幂等键，幂等窗口 24 小时：重放返回同一 `feedbackId` 且 `replayed=true`。正文 1~1000 字；`includeDiagnostics` 必填，诊断通道关闭时必须为 false（为 true 则 400 `EC-54`），为 true 时 `diagnosticBundleId` 必填且须属本设备。频控 3 次/分钟/设备（429 `EC-05`）与 10 次/天/设备（429 `EC-62`）。",
      tags: ["feedback"],
      spec: dualAuthSpec,
    })
    .input(submitInputSchema)
    .output(submitOutputSchema),
};
