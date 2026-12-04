/**
 * Admin 端防护配置 oRPC Contract（A14 `/admin/policies/{policyId}`）。
 *
 * 观测面为主：策略集摘要、条目分页、网络策略投影、应用回执。
 * 唯一写操作 `deactivate`（归档策略集），需精确输入配置名 + 原因。
 *
 * 条目与网络策略的**写入权只在 APP 设备侧**（集成方案 C-23/API-16~22），
 * 本域不提供编辑端点，避免与设备侧版本号产生双写。
 */
import { oc } from "@orpc/contract";

// side-effect 原型扩展：oc.route
import "@orpc/openapi/extensions/route";

import { z } from "zod";

import { protectedSpec } from "@/server/contracts/security";
import { commonErrors } from "@/server/schemas/common";

/** 域标签（管理面 OpenAPI） */
const POLICIES_TAG = "policies";

/** 设备摘要（页头「涉及设备」） */
const policyDeviceSummarySchema = z
  .object({
    deviceId: z.string().describe("设备 ID"),
    name: z.string().describe("设备名"),
    role: z.enum(["master", "member"]).describe("角色"),
    status: z.string().describe("设备状态"),
    lastSeenAt: z.iso.datetime().nullable().describe("最近活跃"),
  })
  .describe("策略集涉及的设备");

/** 策略集详情输出 */
export const policyDetailOutputSchema = z
  .object({
    policyId: z.string().describe("策略集 ID"),
    accountId: z.string().describe("所属账号 ID"),
    accountDisplayName: z.string().nullable().describe("账号展示名"),
    accountEmailMasked: z.string().describe("账号脱敏邮箱"),
    name: z.string().describe("策略集名称"),
    status: z.enum(["active", "archived"]).describe("状态"),
    policyRevision: z.number().int().min(0).describe("策略对象版本（policyRevision）"),
    entriesRevision: z.number().int().min(0).describe("条目版本（entriesRevision）"),
    networkPolicyRevision: z.number().int().min(0).describe("网络策略版本"),
    mergeSpecVersion: z.string().describe("合并规范版本"),
    createdAt: z.iso.datetime().describe("建档时间"),
    updatedAt: z.iso.datetime().describe("更新时间"),
    kindCounts: z
      .object({
        activeEntries: z.number().int().min(0).describe("未删除条目数"),
        deletedEntries: z.number().int().min(0).describe("墓碑条目数"),
        blacklist: z.number().int().min(0).describe("黑名单条目数"),
        whitelist: z.number().int().min(0).describe("白名单条目数"),
        fromSource: z.number().int().min(0).describe("来源条目数"),
      })
      .describe("条目分类计数"),
    devices: z
      .object({
        count: z.number().int().min(0).describe("涉及设备总数"),
        samples: z.array(policyDeviceSummarySchema).describe("设备摘要（≤3，最近活跃优先）"),
      })
      .describe("涉及设备"),
  })
  .describe("防护配置详情");

/** 详情入参 */
export const policyDetailInputSchema = z
  .object({ policyId: z.string().min(1).max(64).describe("策略集 ID") })
  .describe("防护配置详情查询");

/** 条目匹配方式（与 `rule_entries.entry_type` 取值一致） */
export const policyEntryTypeSchema = z
  .enum(["domain", "wildcard", "regex", "adblock"])
  .describe("条目匹配方式");

/** 条目来源（与 `rule_entries.origin` 取值一致） */
export const policyEntryOriginSchema = z.enum(["user", "source"]).describe("条目来源");

/** 条目行 */
export const policyEntryRowSchema = z
  .object({
    entryId: z.string().describe("条目 ID"),
    kind: z.enum(["blacklist", "whitelist"]).describe("名单类型"),
    entryType: policyEntryTypeSchema.describe("条目类型"),
    pattern: z.string().describe("规范化 pattern"),
    rawPattern: z.string().describe("客户端原始输入（与 pattern 不同时 UI 提示）"),
    origin: policyEntryOriginSchema.describe("来源：用户自建 / 规则来源"),
    sourceId: z.string().nullable().describe("来源 ID（origin=source）"),
    note: z.string().nullable().describe("备注"),
    category: z.string().nullable().describe("分类标签"),
    enabled: z.boolean().describe("是否启用"),
    deletedAt: z.iso.datetime().nullable().describe("墓碑时间（非空即已删除）"),
    updatedAt: z.iso.datetime().describe("更新时间"),
  })
  .describe("防护条目");

/** 条目列表入参 */
export const listPolicyEntriesInputSchema = z
  .object({
    policyId: z.string().min(1).max(64).describe("策略集 ID"),
    kind: z.enum(["blacklist", "whitelist"]).optional().describe("名单类型筛选"),
    q: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional()
      .describe("关键词：对 pattern 与原始输入做不区分大小写的模糊匹配（% _ \\ 按字面量处理）"),
    entryType: policyEntryTypeSchema
      .optional()
      .describe("匹配方式筛选（domain/wildcard/regex/adblock）"),
    origin: policyEntryOriginSchema
      .optional()
      .describe("来源筛选（user 用户录入 / source 规则源）"),
    enabled: z.boolean().optional().describe("启停筛选：true 仅启用，false 仅停用，不传为全部"),
    includeDeleted: z.boolean().default(false).describe("是否包含墓碑条目（true 时每页上限 20）"),
    cursor: z.string().optional().describe("上一页返回的 nextCursor"),
    limit: z.number().int().min(1).max(50).default(20).describe("每页条数（1~50）"),
  })
  .describe("防护条目查询");

/** 条目列表输出 */
export const listPolicyEntriesOutputSchema = z
  .object({
    items: z.array(policyEntryRowSchema).describe("当前页条目"),
    nextCursor: z.string().nullable().describe("下一页游标；无更多为 null"),
  })
  .describe("防护条目列表");

/** 网络策略入参 */
export const policyNetworkInputSchema = z
  .object({ policyId: z.string().min(1).max(64).describe("策略集 ID") })
  .describe("网络策略查询");

/** 网络策略输出（原始列投影，字段语义见集成方案 API-49） */
export const policyNetworkOutputSchema = z
  .object({
    networkPolicy: z
      .record(z.string(), z.unknown())
      .nullable()
      .describe("网络策略（无记录为 null）"),
  })
  .describe("网络策略");

/** 应用回执行 */
export const policyReceiptRowSchema = z
  .object({
    deviceId: z.string().describe("设备 ID"),
    deviceName: z.string().nullable().describe("设备名"),
    deviceStatus: z.string().nullable().describe("设备当前状态"),
    revision: z.number().int().min(0).describe("应用到的 revision"),
    result: z.enum(["applied", "rejected", "failed", "rolled_back"]).describe("应用结果"),
    errorCode: z.string().nullable().describe("错误码（失败时）"),
    appliedAt: z.iso.datetime().describe("应用时间"),
    durationMs: z.number().int().nullable().describe("应用耗时（毫秒）"),
    conflictCount: z.number().int().min(0).describe("冲突数"),
  })
  .describe("策略应用回执");

/** 回执列表入参 */
export const listPolicyReceiptsInputSchema = z
  .object({
    policyId: z.string().min(1).max(64).describe("策略集 ID"),
    limit: z.number().int().min(1).max(20).default(10).describe("条数（≤20，默认 10）"),
  })
  .describe("应用回执查询");

/** 回执列表输出 */
export const listPolicyReceiptsOutputSchema = z
  .object({ items: z.array(policyReceiptRowSchema).describe("最近回执（按应用时间倒序）") })
  .describe("应用回执列表");

/** 停用入参 */
export const deactivatePolicyInputSchema = z
  .object({
    policyId: z.string().min(1).max(64).describe("策略集 ID"),
    confirmName: z
      .string()
      .min(1)
      .max(30)
      .meta({ examples: ["Alice 的防护配置"] })
      .describe("二次确认：精确输入配置名称（≤30 字）"),
    reason: z.string().max(200).optional().describe("处置原因（≤200 字，写入审计）"),
  })
  .describe("停用防护配置");

/** 停用输出 */
export const deactivatePolicyOutputSchema = z
  .object({
    policyId: z.string().describe("策略集 ID"),
    status: z.literal("archived").describe("停用后状态"),
    updatedAt: z.iso.datetime().describe("变更时间"),
  })
  .describe("停用结果");

/**
 * 防护配置契约（`policiesAdmin`）。
 */
export const policiesAdminContract = {
  get: oc
    .route({
      method: "GET",
      path: "/policies/{policyId}",
      summary: "查询防护配置详情",
      description:
        "返回策略集版本号、条目分类计数与涉及的设备摘要。权限：internal:policies:view。只读。",
      successDescription: "返回详情；策略集不存在为 NOT_FOUND",
      tags: [POLICIES_TAG],
      spec: protectedSpec,
    })
    .input(policyDetailInputSchema)
    .output(policyDetailOutputSchema)
    .errors(commonErrors),
  listEntries: oc
    .route({
      method: "GET",
      path: "/policies/{policyId}/entries",
      summary: "查询防护条目",
      description:
        "按更新时间倒序分页返回条目；默认不含墓碑，勾选含墓碑时每页上限 20。" +
        "服务端筛选：q/entryType/origin/enabled，均与 cursor 兼容。" +
        "权限：internal:policies:view。只读。",
      successDescription: "返回当前页条目与下一页游标",
      tags: [POLICIES_TAG],
      spec: protectedSpec,
    })
    .input(listPolicyEntriesInputSchema)
    .output(listPolicyEntriesOutputSchema)
    .errors(commonErrors),
  getNetwork: oc
    .route({
      method: "GET",
      path: "/policies/{policyId}/network",
      summary: "查询网络策略投影",
      description:
        "返回该策略集的网络策略原始列投影（DNS / 缓存 / 拦截）；无记录为 null。" +
        "权限：internal:policies:view。只读。",
      successDescription: "返回网络策略或 null",
      tags: [POLICIES_TAG],
      spec: protectedSpec,
    })
    .input(policyNetworkInputSchema)
    .output(policyNetworkOutputSchema)
    .errors(commonErrors),
  listReceipts: oc
    .route({
      method: "GET",
      path: "/policies/{policyId}/receipts",
      summary: "查询策略应用回执",
      description:
        "返回最近的应用回执（成功/拒绝/失败/回滚），用于排障。权限：internal:devices:view。只读。",
      successDescription: "返回最近回执",
      tags: [POLICIES_TAG],
      spec: protectedSpec,
    })
    .input(listPolicyReceiptsInputSchema)
    .output(listPolicyReceiptsOutputSchema)
    .errors(commonErrors),
  deactivate: oc
    .route({
      method: "POST",
      path: "/policies/{policyId}/deactivate",
      summary: "停用（归档）防护配置",
      description:
        "把启用中的策略集置为 archived 并递增 policyRevision；归档后只读，设备仍按最后一次下发内容生效。" +
        "`confirmName` 必须与配置名完全一致。" +
        "权限：internal:policies:manage。破坏性操作，写入审计。",
      successDescription: "返回归档后的状态与变更时间；已归档为 CONFLICT",
      tags: [POLICIES_TAG],
      spec: protectedSpec,
    })
    .input(deactivatePolicyInputSchema)
    .output(deactivatePolicyOutputSchema)
    .errors(commonErrors),
} as const;
