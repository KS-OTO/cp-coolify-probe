/**
 * 条目域 App REST 契约（P2-02：列表 / 新增 / 修改 / 删除）。
 *
 * 依据：APP `03_防护方案与策略对象.md` API-19~API-22 与 `§1.3`/`§1.4`。
 * 路径自带 `/api/v1` 前缀，与 policies / devices 域同口径。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import { SECURITY_APP_JWT } from "../rule-data/openapi-base";

/**
 * 条目域错误码（复用冻结目录）。
 *
 * `EC-03` 401 / `EC-29` 403（member、跨账号、来源条目只读）/
 * `EC-55` 422（字段非法、缺幂等键、归档集写入、白名单不接受 regex/adblock）/
 * `EC-20` 422（语法非法）/ `EC-21` 409（黑名单重复或黑白冲突）/ `EC-22` 409（额度满）/
 * `EC-23` 409（白名单重复）/ `EC-50` 404（条目不存在）/ `EC-82` 409（`expectedUpdatedAt` 冲突）/
 * `EC-98` 409（同键不同体）/ `RATE_LIMITED` 429。
 */
export const ENTRY_ERROR_CODES = {
  notAuthenticated: "EC-03",
  forbidden: "EC-29",
  invalid: "EC-55",
  syntax: "EC-20",
  duplicateBlack: "EC-21",
  quotaExceeded: "EC-22",
  duplicateWhite: "EC-23",
  notFound: "EC-50",
  revisionConflict: "EC-82",
  replay: "EC-98",
  rateLimited: "RATE_LIMITED",
} as const;

/** 域错误码 → 对外消息 */
export const entryErrors = {
  [ENTRY_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [ENTRY_ERROR_CODES.forbidden]: { message: "无权限或方案不属于当前账号" },
  [ENTRY_ERROR_CODES.invalid]: { message: "字段校验失败" },
  [ENTRY_ERROR_CODES.syntax]: { message: "规则语法非法" },
  [ENTRY_ERROR_CODES.duplicateBlack]: { message: "同表已存在相同条目或黑白冲突" },
  [ENTRY_ERROR_CODES.quotaExceeded]: { message: "自建条目额度已用尽" },
  [ENTRY_ERROR_CODES.duplicateWhite]: { message: "白名单已存在相同条目" },
  [ENTRY_ERROR_CODES.notFound]: { message: "条目不存在" },
  [ENTRY_ERROR_CODES.revisionConflict]: { message: "条目已被修改，请刷新后重试" },
  [ENTRY_ERROR_CODES.replay]: { message: "同键不同体，请更换 Idempotency-Key" },
  [ENTRY_ERROR_CODES.rateLimited]: { message: "触发限流" },
} as const;

/** 域错误码 → HTTP 状态（挂载点与 spec 生成器合并进 `errorStatusMap`） */
export const ENTRY_ERROR_STATUS_MAP = {
  [ENTRY_ERROR_CODES.notAuthenticated]: 401,
  [ENTRY_ERROR_CODES.forbidden]: 403,
  [ENTRY_ERROR_CODES.invalid]: 422,
  [ENTRY_ERROR_CODES.syntax]: 422,
  [ENTRY_ERROR_CODES.duplicateBlack]: 409,
  [ENTRY_ERROR_CODES.quotaExceeded]: 409,
  [ENTRY_ERROR_CODES.duplicateWhite]: 409,
  [ENTRY_ERROR_CODES.notFound]: 404,
  [ENTRY_ERROR_CODES.revisionConflict]: 409,
  [ENTRY_ERROR_CODES.replay]: 409,
  [ENTRY_ERROR_CODES.rateLimited]: 429,
} as const;

/** 账号通道 */
function appJwtSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_APP_JWT]: [] }] };
}

/** 条目类别 */
const entryKindSchema = z.enum(["blacklist", "whitelist"]);

/** 条目类型 */
const entryTypeSchema = z.enum(["domain", "wildcard", "regex", "adblock"]);

/** 额度格（`used`/`quota` 成对，APP `QuotaBreakdown`） */
const quotaCellSchema = z.strictObject({
  /** 已用 */
  used: z.int().nonnegative(),
  /** 额度 */
  quota: z.int().nonnegative(),
});

/** 五类额度明细 */
const quotaBreakdownSchema = z.strictObject({
  /** 用户黑名单 */
  blacklist: quotaCellSchema,
  /** 用户白名单 */
  whitelist: quotaCellSchema,
  /** 社区订阅条目 */
  community: quotaCellSchema,
  /** 官方源条目 */
  official: quotaCellSchema,
  /** 合计 */
  total: quotaCellSchema,
});

/** 条目读模型（APP `RuleEntry`） */
const entrySchema = z.strictObject({
  /** `rle_` + 26 位 Crockford ULID */
  entryId: z.string(),
  /** 类别 */
  kind: entryKindSchema,
  /** 类型 */
  entryType: entryTypeSchema,
  /** 原始值（回显用户输入，不改写） */
  pattern: z.string(),
  /** 规范化值（去重与下发使用） */
  normalizedPattern: z.string(),
  /** `user` / `source` */
  origin: z.enum(["user", "source"]),
  /** 来源标识（`origin=source` 时非空） */
  sourceId: z.string().nullable(),
  /** 是否启用 */
  enabled: z.boolean(),
  /** 是否只读（来源条目恒 true） */
  readOnly: z.boolean(),
  /** 备注 */
  note: z.string().nullable(),
  /** 分组 */
  category: z.string().nullable(),
  /** 规则归类 */
  ruleClass: z.enum(["user_black", "user_white", "community", "official"]),
  /** 创建时间 */
  createdAt: z.string(),
  /** 更新时间 */
  updatedAt: z.string(),
});

/** 条目域契约 */
export const entriesContract = {
  listEntries: oc
    .route({
      method: "GET",
      path: "/api/v1/policies/{policyId}/entries",
      successStatus: 200,
      summary: "条目列表（APP API-19）",
      description:
        "仅账号令牌；`kind` 缺省返回全部类别，`custom` 是 `blacklist` 别名；`q` 按规范化值子串匹配（2~64 字符）；分页为 keyset（`updatedAt` 倒序 + `entryId` 倒序），未知 `cursor` 回退首屏。读接口 60 次/分钟/账号。",
      tags: ["entries"],
      spec: appJwtSpec,
    })
    .input(
      z.strictObject({
        /** 目标方案 */
        policyId: z.string().min(1).max(64),
        /** 类别过滤 */
        kind: z.enum(["blacklist", "whitelist", "source", "custom"]).optional(),
        /** 来源过滤 */
        sourceId: z.string().min(1).max(64).optional(),
        /** 关键词（2~64） */
        q: z.string().min(1).max(64).optional(),
        /** 分页锚（不透明串，`updatedAt|entryId` 编码） */
        cursor: z.string().min(1).max(256).optional(),
        /** 每页条数（1~50，默认 50；HTTP query 为字符串，需 coerce） */
        pageSize: z.coerce.number().int().min(1).max(50).optional(),
      }),
    )
    .output(
      z.strictObject({
        /** 当前页条目 */
        items: z.array(entrySchema),
        /** 下一页锚（无更多为 null） */
        nextCursor: z.string().nullable(),
        /** 是否还有下一页 */
        hasMore: z.boolean(),
        /** 账号级自建条目额度 */
        quota: z.strictObject({ used: z.int().nonnegative(), limit: z.int().positive() }),
        /** 本集条目数 */
        thisPolicyQuota: z.int().nonnegative(),
        /** 五类明细 */
        quotaBreakdown: quotaBreakdownSchema,
      }),
    )
    .errors(entryErrors),

  createEntry: oc
    .route({
      method: "POST",
      path: "/api/v1/policies/{policyId}/entries",
      successStatus: 201,
      summary: "新增条目（APP API-20）",
      description:
        "仅账号令牌 + master；`Idempotency-Key` 必填（`validateOnly=true` 时不需要）。`pattern` 与 `domain` 二选一，服务端归一化并回传 `entryType`。黑名单接受 domain/wildcard/regex/adblock，白名单只接受 domain/wildcard。同表重复 409 EC-21（白名单 EC-23），黑白互斥同值 409 EC-21（`data.conflictList`）。额度按账号全部活跃集求和，写入前同事务重算，超限 409 EC-22。写 30 次/分钟/账号。",
      tags: ["entries"],
      spec: appJwtSpec,
    })
    .input(
      z.strictObject({
        /** 目标方案 */
        policyId: z.string().min(1).max(64),
        /** 类别 */
        kind: entryKindSchema,
        /** 显式类型（缺省按语法推断） */
        entryType: entryTypeSchema.optional(),
        /** 规则值 */
        pattern: z.string().min(1).max(1024).optional(),
        /** 域名便捷入口（与 `pattern` 二选一） */
        domain: z.string().min(1).max(1032).optional(),
        /** 备注（≤64） */
        note: z.string().min(1).max(64).optional(),
        /** 分组（≤32） */
        category: z.string().min(1).max(32).optional(),
        /** 只校验不落库 */
        validateOnly: z.boolean().optional(),
      }),
    )
    .output(
      z.strictObject({
        /** 条目（`validateOnly` 时为预览对象，`entryId` 为空串） */
        entry: entrySchema,
        /** 编译结果 */
        compile: z.strictObject({
          /** `ok` / `rejected` */
          status: z.enum(["ok", "rejected"]),
          /** 拒绝原因 */
          reason: z.string().nullable(),
        }),
        /** 账号级额度 */
        quota: z.strictObject({ used: z.int().nonnegative(), limit: z.int().positive() }),
        /** 五类明细 */
        quotaBreakdown: quotaBreakdownSchema,
        /** 本次去重合并条数（批量语法） */
        dedupedCount: z.int().nonnegative(),
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
      }),
    )
    .errors(entryErrors),

  updateEntry: oc
    .route({
      method: "PATCH",
      path: "/api/v1/policies/{policyId}/entries/{entryId}",
      successStatus: 200,
      summary: "修改条目（APP API-21）",
      description:
        "仅账号令牌 + master；`Idempotency-Key` 必填。空补丁 422 EC-55。来源条目 403 EC-29（`data.hint=COPY_AS_USER`）。带 `expectedUpdatedAt` 时走 CAS，冲突 409 EC-82（`data.reason=entry_revision_conflict`）。改 `pattern` 只推进 `entriesRevision`，`policyRevision` 不变。写 30 次/分钟/账号。",
      tags: ["entries"],
      spec: appJwtSpec,
    })
    .input(
      z.strictObject({
        /** 目标方案 */
        policyId: z.string().min(1).max(64),
        /** 目标条目 */
        entryId: z.string().min(1).max(64),
        /** 新规则值 */
        pattern: z.string().min(1).max(1024).optional(),
        /** 新域名（与 `pattern` 二选一） */
        domain: z.string().min(1).max(1032).optional(),
        /** 备注（传 null 清空） */
        note: z.string().max(64).nullable().optional(),
        /** 分组（传 null 清空） */
        category: z.string().max(32).nullable().optional(),
        /** 启用开关 */
        enabled: z.boolean().optional(),
        /** 期望更新时间（RFC3339） */
        expectedUpdatedAt: z.string().min(1).max(64).optional(),
      }),
    )
    .output(
      z.strictObject({
        /** 更新后的条目 */
        entry: entrySchema,
        /** 账号级额度 */
        quota: z.strictObject({ used: z.int().nonnegative(), limit: z.int().positive() }),
        /** 五类明细 */
        quotaBreakdown: quotaBreakdownSchema,
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
      }),
    )
    .errors(entryErrors),

  deleteEntry: oc
    .route({
      method: "DELETE",
      path: "/api/v1/policies/{policyId}/entries/{entryId}",
      successStatus: 200,
      summary: "删除条目（APP API-22）",
      description:
        "仅账号令牌 + master；软删 + 墓碑 90 天（墓碑期内同键重建复用同一行，`entryId` 不变，不额外占额度）。重复删除 404 EC-50；来源条目 403 EC-29（`data.hint=COPY_AS_USER`）；归档集写入 409 EC-55（`data.reason=archived`）。写 30 次/分钟/账号。",
      tags: ["entries"],
      spec: appJwtSpec,
    })
    .input(
      z.strictObject({
        /** 目标方案 */
        policyId: z.string().min(1).max(64),
        /** 目标条目 */
        entryId: z.string().min(1).max(64),
        /** 断言类别（不匹配按不存在处理） */
        kind: entryKindSchema.optional(),
        /** 删除原因（≤64） */
        reason: z.string().min(1).max(64).optional(),
      }),
    )
    .output(
      z.strictObject({
        /** 固定 `ok` */
        status: z.literal("ok"),
        /** 账号级额度 */
        quota: z.strictObject({ used: z.int().nonnegative(), limit: z.int().positive() }),
        /** 五类明细 */
        quotaBreakdown: quotaBreakdownSchema,
        /** 墓碑到期时间（RFC3339） */
        tombstoneUntil: z.string(),
        /** 是否命中幂等重放 */
        replayed: z.boolean(),
      }),
    )
    .errors(entryErrors),
};
