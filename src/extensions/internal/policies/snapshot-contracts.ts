/**
 * 策略快照契约（P2-05 / APP API-68）。
 *
 * 路径 `GET /api/v1/policies/{policyId}/policy`，**仅设备令牌**（账号令牌不可直接拉取，
 * 避免无设备绑定）；响应只含策略对象引用，不含规则正文与任何签名材料。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { deviceTokenSpec } from "@/extensions/internal/policies/device-token-spec";
import { ADVANCED_SETTING_KEYS, SNAPSHOT_INCLUDES } from "@/lib/contract/policy-snapshot";

/** 错误码 */
export const SNAPSHOT_ERROR_CODES = {
  notAuthenticated: "EC-03",
  tokenExpired: "EC-04",
  forbidden: "EC-29",
  invalidField: "EC-55",
  conflict: "EC-82",
  rateLimited: "RATE_LIMITED",
} as const;

/** 错误定义 */
export const snapshotErrors = {
  [SNAPSHOT_ERROR_CODES.notAuthenticated]: {
    status: 401,
    message: "未登录",
    description: "缺少设备令牌（账号令牌不可直接拉取策略对象）",
  },
  [SNAPSHOT_ERROR_CODES.tokenExpired]: {
    status: 401,
    message: "设备令牌已过期",
    description: "令牌过期或已吊销，需重新申请",
  },
  [SNAPSHOT_ERROR_CODES.forbidden]: {
    status: 403,
    message: "无权限访问该策略",
    description: "跨集、令牌无本集或 `selection[]` 引用非法",
  },
  [SNAPSHOT_ERROR_CODES.invalidField]: {
    status: 422,
    message: "参数不合法",
    description: "`policyId`/`include`/`ifNoneMatch` 非法",
  },
  [SNAPSHOT_ERROR_CODES.conflict]: {
    status: 409,
    message: "端上版本高于服务端",
    description: "`policy_revision_conflict`，需重新同步",
  },
  [SNAPSHOT_ERROR_CODES.rateLimited]: {
    status: 429,
    message: "请求过于频繁",
    description: "超过 60 次/分钟/设备",
  },
} as const;

/** 源订阅引用 */
const selectionSchema = z.object({
  sourceId: z.string().describe("源标识"),
  tier: z.string().describe("档位"),
  path: z.string().describe("站内相对路径"),
  sha256: z.string().describe("内容摘要"),
  bytes: z.number().int().describe("字节数"),
  ruleCount: z.number().int().describe("规则条数"),
});

/** 高级设置 */
const advancedSettingsSchema: z.ZodType<Record<string, unknown>> = z.object(
  Object.fromEntries(ADVANCED_SETTING_KEYS.map((key) => [key, z.unknown()])),
);

/** 解析器设置 */
const networkPolicySchema = z
  .object({
    resolutionMode: z.string().describe("解析模式"),
    dnsMode: z.string().nullable().describe("加密传输方式"),
    upstreams: z.array(z.unknown()).describe("上游列表（`system` 恒空数组）"),
    upstreamMode: z.string().describe("上游选择策略"),
    timeoutMs: z.number().int().describe("超时毫秒"),
    bootstrapDns: z.array(z.string()).describe("引导 DNS"),
    fallbackUpstreams: z.array(z.unknown()).describe("回落上游"),
    blockMode: z.string().describe("拦截方式"),
    blockCustomIps: z.array(z.string()).describe("自定义拦截 IP"),
  })
  .describe("网络策略解析器设置");

/** 快照输出 */
const snapshotSchema = z
  .object({
    policyRevision: z.number().int().describe("策略版本（304 不变）"),
    etag: z.string().describe("弱 ETag，与响应头一致"),
    minAppVersion: z.string().describe("端上最低版本，低于仅提示升级"),
    notModified: z.boolean().describe("是否命中 `If-None-Match`（此时 304 无体）"),
    entriesCount: z.number().int().describe("本集活跃条目数"),
    entriesRevision: z.number().int().describe("条目引用版本（与策略版本独立演进）"),
    mergeSpecVersion: z.string().describe("冲突合并规范版本"),
    generatedAt: z.string().describe("策略对象生成时刻"),
    selectionSnapshotAt: z.string().describe("选择快照生成时刻"),
    networkPolicy: networkPolicySchema.optional(),
    advancedSettings: advancedSettingsSchema.optional(),
    selection: z.array(selectionSchema).optional(),
  })
  .describe("策略对象快照");

/** 策略快照契约 */
export const snapshotContract = {
  getPolicySnapshot: oc
    .route({
      method: "GET",
      path: "/api/v1/policies/{policyId}/policy",
      summary: "拉取策略对象",
      description: [
        "设备令牌专用（账号令牌不可直接拉取）。响应只含网络策略、高级设置与源订阅引用，不含规则正文与任何签名材料。",
        "`ETag` 为弱校验器：命中 `If-None-Match` 返回 304 空体，`policyRevision` 不变。",
        "",
        "业务规则：",
        "- 跨集或 `selection[]` 引用非法 → 403 `EC-29`（不泄露存在性）",
        "- 读取 60 次/分钟/设备 → 429 `RATE_LIMITED`",
      ].join("\n"),
      tags: ["policies"],
      successStatus: 200,
      spec: deviceTokenSpec,
    })
    .input(
      z.object({
        policyId: z.string().min(1).describe("本机所属集"),
        include: z.enum(SNAPSHOT_INCLUDES).optional().describe("分段选择，缺省 `both`（三段全含）"),
        ifNoneMatch: z.string().optional().describe("兼容别名，v2.1 废弃；请求头优先"),
      }),
    )
    .output(snapshotSchema)
    .errors(snapshotErrors),
} as const;
