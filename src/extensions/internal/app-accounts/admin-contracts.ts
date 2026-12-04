/**
 * Admin 端 APP 账号 oRPC Contract（A12 列表 / A13 详情，内部层）。
 *
 * 归属：`docs/requirements/v2.0/后台-APP业务域-页面设计.md` §2 / §3。
 * 权限：`internal:app-accounts:view`（列表）/ `internal:app-accounts:detail`（详情）。
 * 只读：本域不提供任何写入口——设备处置与策略集停用分别在 devices / policies 域。
 *
 * 分页：keyset（排序值 + `accountId`），非法/过期游标映射 `EC-55`（不是 500）。
 */
import { oc } from "@orpc/contract";

// ⚠️ side-effect 原型扩展：oc.route 由此挂载
import "@orpc/openapi/extensions/route";

import { z } from "zod";

import { protectedSpec } from "@/server/contracts/security";
import { commonErrors } from "@/server/schemas/common";

/** 域标签（spec-base.ts 的 tags 数组同步登记描述） */
const APP_ACCOUNTS_TAG = "app-accounts";

/** 列表行（A12 表格列） */
export const appAccountRowSchema = z
  .object({
    accountId: z
      .string()
      .min(1)
      .meta({ examples: ["acc_01J9QP4M2X8V6K3T1R7N5B0D8E"] })
      .describe("账号 ID（APP 账号，本地 26 位 Crockford ULID）"),
    displayName: z
      .string()
      .nullable()
      .meta({ examples: ["Alice 王"] })
      .describe("展示名（Casdoor；首次登录未回填时为 null）"),
    emailMasked: z
      .string()
      .meta({ examples: ["a***@example.com"] })
      .describe("脱敏邮箱（后台不提供明文邮箱）"),
    locale: z
      .string()
      .nullable()
      .meta({ examples: ["zh-CN"] })
      .describe("语言偏好"),
    timezone: z
      .string()
      .nullable()
      .meta({ examples: ["Asia/Shanghai"] })
      .describe("时区偏好"),
    idpIssuer: z
      .string()
      .meta({ examples: ["https://casdoor.example.com"] })
      .describe("身份提供方 issuer（前端只展示 host）"),
    lastAuthAt: z.iso
      .datetime()
      .nullable()
      .meta({ examples: ["2026-11-20T08:00:00.000Z"] })
      .describe("最近一次认证时间；从未登录为 null"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-11-01T00:00:00.000Z"] })
      .describe("本地建档时间"),
    activeDevices: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [2] })
      .describe("活跃设备数"),
    totalDevices: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [3] })
      .describe("未移除设备总数"),
    policyId: z
      .string()
      .nullable()
      .meta({ examples: ["pol_01J9QP4M2X"] })
      .describe("防护配置 ID"),
    policyStatus: z
      .enum(["active", "archived"])
      .nullable()
      .meta({ examples: ["active"] })
      .describe("防护配置状态；无配置为 null"),
    policyName: z
      .string()
      .nullable()
      .meta({ examples: ["默认防护"] })
      .describe("防护配置名称；无配置为 null"),
    grantedConsents: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [2] })
      .describe("已授权设备数"),
    revokedConsents: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [1] })
      .describe("已撤回设备数"),
    unsetConsents: z
      .number()
      .int()
      .min(0)
      .meta({ examples: [0] })
      .describe("未表态设备数（同意表无行；= 设备总数 - 已登记同意数）"),
  })
  .describe("账号列表行（APP 账号）");

/** 列表输入（筛选 + keyset 分页） */
export const listAppAccountsInputSchema = z
  .object({
    q: z
      .string()
      .min(2)
      .max(64)
      .optional()
      .meta({ examples: ["alice"] })
      .describe("关键词：展示名 / 脱敏邮箱模糊匹配（2~64 字符）"),
    consent: z
      .enum(["granted", "revoked", "none"])
      .optional()
      .meta({ examples: ["granted"] })
      .describe("同意态筛选：已授权 / 已撤回 / 未表态"),
    policy: z
      .enum(["active", "archived", "none"])
      .optional()
      .meta({ examples: ["active"] })
      .describe("防护配置筛选：生效 / 归档 / 无配置"),
    from: z.iso.datetime().optional().describe("建档时间下界（含，ISO 8601）"),
    to: z.iso.datetime().optional().describe("建档时间上界（含，ISO 8601）"),
    sort: z
      .enum(["lastAuthAt", "createdAt"])
      .default("lastAuthAt")
      .describe("排序字段（lastAuthAt 优先，NULL 排末尾）"),
    order: z.enum(["asc", "desc"]).default("desc").describe("排序方向"),
    cursor: z.string().min(1).optional().describe("游标（keyset；上一页响应回传，不透明）"),
    limit: z.number().int().min(1).max(50).default(20).describe("每页条数（1~50，默认 20）"),
  })
  .describe("账号列表查询（APP 账号）");

/** 列表输出 */
export const listAppAccountsOutputSchema = z
  .object({
    items: z.array(appAccountRowSchema).describe("当前页行"),
    total: z
      .number()
      .int()
      .min(0)
      .max(10000)
      .meta({ examples: [128] })
      .describe("命中总数（封顶 10000）"),
    totalCapped: z
      .boolean()
      .meta({ examples: [false] })
      .describe("总数是否被 10000 截断（true 时前端不展示精确总数）"),
    nextCursor: z
      .string()
      .nullable()
      .describe("下一页游标；无更多为 null。更换排序后旧游标失效（422 EC-55）"),
  })
  .describe("账号列表结果（APP 账号）");

/** 策略集摘要（A13 概览 tab） */
export const accountPolicySummarySchema = z
  .object({
    policyId: z.string().min(1).describe("策略集 ID"),
    name: z.string().describe("策略集名称"),
    status: z.enum(["active", "archived"]).describe("状态"),
    policyRevision: z.number().int().min(0).describe("策略对象版本号"),
    entriesRevision: z.number().int().min(0).describe("条目版本号（与 policyRevision 独立演进）"),
    networkPolicyRevision: z.number().int().min(0).describe("网络策略版本号"),
    mergeSpecVersion: z
      .string()
      .min(1)
      .meta({ examples: ["1"] })
      .describe("合并规范版本"),
    updatedAt: z.iso.datetime().describe("最后更新时间"),
  })
  .describe("账号名下防护配置摘要");

/** 详情输出（A13） */
export const appAccountDetailOutputSchema = z
  .object({
    account: z
      .object({
        accountId: z.string().min(1).describe("账号 ID"),
        displayName: z.string().nullable().describe("展示名"),
        emailMasked: z.string().describe("脱敏邮箱"),
        locale: z.string().nullable().describe("语言偏好"),
        timezone: z.string().nullable().describe("时区偏好"),
        idpIssuer: z.string().describe("身份提供方 issuer"),
        casdoorSubSuffix: z
          .string()
          .length(6)
          .meta({ examples: ["ea2543"] })
          .describe("末 6 位（Casdoor sub；人工核对用，完整 sub 不出后台）"),
        lastAuthAt: z.iso.datetime().nullable().describe("最近认证时间"),
        createdAt: z.iso.datetime().describe("本地建档时间"),
        updatedAt: z.iso.datetime().describe("最近更新时间"),
      })
      .describe("账号基本信息"),
    devices: z
      .object({
        active: z.number().int().min(0).describe("活跃设备数"),
        total: z.number().int().min(0).describe("未移除设备总数"),
      })
      .describe("设备计数"),
    policy: accountPolicySummarySchema.nullable().describe("防护配置；无配置为 null"),
    consent: z
      .object({
        granted: z.number().int().min(0).describe("已授权设备数"),
        revoked: z.number().int().min(0).describe("已撤回设备数"),
      })
      .describe("统计同意计数"),
    counts: z
      .object({
        notificationUnread: z.number().int().min(0).describe("未读且未过期通知数"),
        feedbackOpen: z.number().int().min(0).describe("待处理反馈数（status=received）"),
        diagnostics: z.number().int().min(0).describe("诊断包总数"),
      })
      .describe("关联业务计数"),
    legacyUserId: z
      .string()
      .nullable()
      .describe("遗留 staff 身份（v1；accounts.account_id = casdoor_sub 命中的 user_id）"),
  })
  .describe("账号详情（APP 账号）");

/** 详情输入 */
export const getAppAccountInputSchema = z
  .object({
    accountId: z.string().min(1).describe("账号 ID"),
  })
  .describe("账号详情查询（APP 账号）");

/** 设备成员行（A13 设备 tab） */
export const accountDeviceRowSchema = z
  .object({
    deviceId: z.string().min(1).describe("设备 ID"),
    name: z.string().describe("设备名（用户自取或系统默认）"),
    platform: z.string().describe("平台：macos / windows / android / ios"),
    appVersion: z.string().nullable().describe("最近上报的 APP 版本"),
    deviceModel: z.string().nullable().describe("设备型号（旧客户端可能为 null）"),
    deviceType: z
      .enum(["phone", "tablet", "tv", "desktop", "other"])
      .nullable()
      .describe("设备类型（旧客户端可能为 null）"),
    role: z.enum(["master", "member"]).describe("角色：master 可管理，member 仅本机视角"),
    status: z.enum(["active", "suspended", "removed"]).describe("设备状态"),
    lastHeartbeatAt: z.iso.datetime().nullable().describe("最近心跳"),
    lastSeenAt: z.iso.datetime().nullable().describe("最近活跃"),
    joinedVia: z
      .enum(["claim", "invite", "register"])
      .nullable()
      .describe("入组方式：claim=登录认领，invite=邀请码，register=匿名登记"),
    joinedAt: z.iso.datetime().nullable().describe("入组时间"),
    endedAt: z.iso.datetime().nullable().describe("退出时间；在组内为 null"),
    slotHeld: z.boolean().describe("是否占用设备槽位"),
  })
  .describe("账号下的设备成员");

/** 设备成员列表输入 */
export const listAccountDevicesInputSchema = z
  .object({
    accountId: z.string().min(1).describe("账号 ID"),
    q: z.string().max(64).optional().describe("关键词（匹配设备名，忽略大小写）"),
    status: z
      .enum(["active", "suspended", "removed"])
      .optional()
      .describe("设备状态筛选；缺省排除 removed"),
    role: z.enum(["master", "member"]).optional().describe("角色筛选"),
    deviceId: z.string().min(1).max(64).optional().describe("设备 ID 精确匹配"),
    platform: z.string().min(1).max(32).optional().describe("平台筛选（精确匹配）"),
    deviceType: z
      .enum(["phone", "tablet", "tv", "desktop", "other"])
      .optional()
      .describe("设备类型筛选"),
    cursor: z.string().optional().describe("上一页返回的 nextCursor"),
    limit: z.number().int().min(1).max(50).default(20).describe("每页条数（1~50，默认 20）"),
  })
  .describe("设备成员查询");

/** 设备成员列表输出 */
export const listAccountDevicesOutputSchema = z
  .object({
    items: z.array(accountDeviceRowSchema).describe("当前页设备"),
    nextCursor: z.string().nullable().describe("下一页游标；无更多为 null"),
  })
  .describe("设备成员列表结果");

/** v1 遗留规则文件行（A13 遗留 tab） */
export const accountRuleFileRowSchema = z
  .object({
    id: z.string().min(1).describe("文件记录 ID"),
    name: z.string().min(1).describe("文件名（用户可读）"),
    sizeBytes: z.number().int().min(0).describe("字节大小"),
    lineCount: z.number().int().min(0).describe("行数（JSONL）"),
    version: z.number().int().min(1).describe("版本（覆盖写入自增）"),
    lastDeviceId: z.string().nullable().describe("最近写入设备；旧版未上报为 null"),
    createdAt: z.iso.datetime().describe("创建时间"),
    updatedAt: z.iso.datetime().describe("最近更新时间"),
  })
  .describe("遗留规则文件（v1）");

/** v1 遗留规则文件查询输入 */
export const listAccountRuleFilesInputSchema = z
  .object({
    accountId: z.string().min(1).describe("账号 ID"),
    cursor: z.string().optional().describe("上一页返回的 nextCursor"),
    limit: z.number().int().min(1).max(50).default(20).describe("每页条数（1~50，默认 20）"),
  })
  .describe("遗留规则文件查询（v1）");

/** v1 遗留规则文件查询输出 */
export const listAccountRuleFilesOutputSchema = z
  .object({
    items: z.array(accountRuleFileRowSchema).describe("当前页文件（按最近更新倒序）"),
    nextCursor: z.string().nullable().describe("下一页游标；无更多为 null"),
  })
  .describe("遗留规则文件列表结果（v1）");

/** 统计同意行（A13 同意 tab） */
export const accountConsentRowSchema = z
  .object({
    deviceId: z.string().min(1).describe("设备 ID"),
    deviceName: z.string().nullable().describe("设备名"),
    state: z.enum(["granted", "revoked"]).describe("同意态（无记录即未表态）"),
    consentEpoch: z.number().int().min(0).describe("同意代次（撤回后重授递增）"),
    consentVersion: z.string().min(1).describe("同意版本（撤回重授递增）"),
    consentedAt: z.iso.datetime().nullable().describe("授权时间"),
    revokedAt: z.iso.datetime().nullable().describe("撤回时间"),
    updatedAt: z.iso.datetime().describe("最近变更时间"),
  })
  .describe("设备统计同意");

/** 同意列表输入 */
export const listAccountConsentsInputSchema = z
  .object({
    accountId: z.string().min(1).describe("账号 ID"),
  })
  .describe("统计同意查询");

/** 同意列表输出 */
export const listAccountConsentsOutputSchema = z
  .object({
    items: z.array(accountConsentRowSchema).describe("已表态设备（按最近变更倒序）"),
  })
  .describe("统计同意列表结果");

/** 最近活动输入 */
export const accountActivityInputSchema = z
  .object({
    accountId: z.string().min(1).describe("账号 ID"),
    limit: z.number().int().min(1).max(20).default(15).describe("反馈摘要条数上限（≤20，默认 15）"),
  })
  .describe("最近活动查询");

/** 最近活动输出（通知 ≤10、反馈 ≤5） */
export const accountActivityOutputSchema = z
  .object({
    notifications: z
      .array(
        z.object({
          notificationId: z.string().min(1).describe("通知 ID"),
          kind: z.string().describe("通知类型"),
          titleKey: z.string().describe("标题 messageKey"),
          severity: z.string().describe("级别"),
          read: z.boolean().describe("是否已读"),
          createdAt: z.iso.datetime().describe("创建时间"),
        }),
      )
      .describe("最近通知（≤10）"),
    feedback: z
      .array(
        z.object({
          feedbackId: z.string().min(1).describe("反馈 ID"),
          category: z.string().describe("分类"),
          status: z.string().describe("处理状态"),
          createdAt: z.iso.datetime().describe("提交时间"),
        }),
      )
      .describe("最近反馈（≤5）"),
  })
  .describe("账号最近活动");

/** APP 账号管理面契约聚合 */
export const appAccountsAdminContract = {
  list: oc
    .route({
      method: "GET",
      path: "/app-accounts",
      summary: "查询 APP 账号列表",
      description:
        "后台运营视角分页查询 APP 账号，支持关键词、同意态、防护配置与建档时间筛选。" +
        "权限：internal:app-accounts:view。只读。",
      successDescription: "返回当前页账号、命中总数与下一页游标",
      tags: [APP_ACCOUNTS_TAG],
      spec: protectedSpec,
    })
    .input(listAppAccountsInputSchema)
    .output(listAppAccountsOutputSchema)
    .errors(commonErrors),
  get: oc
    .route({
      method: "GET",
      path: "/app-accounts/{accountId}",
      summary: "查询 APP 账号详情",
      description:
        "返回账号基本信息、设备计数、防护配置摘要、统计同意计数与关联业务计数。" +
        "权限：internal:app-accounts:detail。只读。",
      successDescription: "返回账号详情；账号不存在为 NOT_FOUND",
      tags: [APP_ACCOUNTS_TAG],
      spec: protectedSpec,
    })
    .input(getAppAccountInputSchema)
    .output(appAccountDetailOutputSchema)
    .errors(commonErrors),
  listDevices: oc
    .route({
      method: "GET",
      path: "/app-accounts/{accountId}/devices",
      summary: "查询账号下的设备成员",
      description:
        "按最近活跃倒序分页返回账号下未移除的设备，含入组方式与槽位占用。" +
        "权限：internal:devices:view。只读。",
      successDescription: "返回当前页设备与下一页游标",
      tags: [APP_ACCOUNTS_TAG],
      spec: protectedSpec,
    })
    .input(listAccountDevicesInputSchema)
    .output(listAccountDevicesOutputSchema)
    .errors(commonErrors),
  listLegacyRuleFiles: oc
    .route({
      method: "GET",
      path: "/app-accounts/{accountId}/rule-files",
      summary: "查询账号的 v1 遗留规则文件",
      description:
        "按 APP 账号桥接的 v1 staff 身份（accounts.account_id = casdoor_sub）列出 rule_files，" +
        "含文件名、大小、条数、版本与更新时间，供 v1/v2 对账。" +
        "权限：internal:app-accounts:view。只读。",
      successDescription: "返回当前页文件与下一页游标；账号不存在为 NOT_FOUND",
      tags: [APP_ACCOUNTS_TAG],
      spec: protectedSpec,
    })
    .input(listAccountRuleFilesInputSchema)
    .output(listAccountRuleFilesOutputSchema)
    .errors(commonErrors),
  listConsents: oc
    .route({
      method: "GET",
      path: "/app-accounts/{accountId}/consents",
      summary: "查询账号下设备的统计同意",
      description:
        "返回已表态设备的同意态与代次；未表态设备不出现在结果中。" +
        "权限：internal:stats:view。只读。",
      successDescription: "返回同意行（按最近变更倒序）",
      tags: [APP_ACCOUNTS_TAG],
      spec: protectedSpec,
    })
    .input(listAccountConsentsInputSchema)
    .output(listAccountConsentsOutputSchema)
    .errors(commonErrors),
  recentActivity: oc
    .route({
      method: "GET",
      path: "/app-accounts/{accountId}/activity",
      summary: "查询账号最近通知与反馈",
      description:
        "返回最近 10 条未过期通知与最近 5 条反馈，供运营判断是否需要跟进。" +
        "权限：internal:feedback:view。只读。",
      successDescription: "返回通知与反馈摘要",
      tags: [APP_ACCOUNTS_TAG],
      spec: protectedSpec,
    })
    .input(accountActivityInputSchema)
    .output(accountActivityOutputSchema)
    .errors(commonErrors),
} as const;
