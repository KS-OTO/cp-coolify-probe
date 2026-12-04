/**
 * oRPC 共享 Schema（跨域复用，禁止重复定义）。
 *
 * 契约 §7.3：分页统一 `{ page, pageSize, keyword?, filters? }` →
 * `{ items, total, page, pageSize }`；pageSize 上限 100。
 */
// oRPC v2：`.route` 是 @orpc/openapi 的 builder 扩展（side-effect 注册）。
// 本模块是全部 contract 的公共依赖，在此集中注册一次即对全部 contract 生效。
import "@orpc/openapi/extensions/route";
import { z } from "zod";

/** 分页入参（query 参数，coerce 支持字符串） */
export const paginationInputSchema = z.object({
  page: z.coerce.number().int().positive().default(1).describe("页码（从 1 开始）"),
  pageSize: z.coerce.number().int().positive().max(100).default(20).describe("每页条数（≤100）"),
});

/** 分页响应通用形状（items 由各域覆盖） */
export const paginationOutputSchema = z.object({
  total: z.number().int().nonnegative().describe("总条数"),
  page: z.number().int().positive().describe("当前页"),
  pageSize: z.number().int().positive().describe("每页条数"),
});

/** ID 路径参数 */
export const idParamSchema = z.object({
  id: z.string().min(1).describe("资源 ID（Nano ID 21 字符）"),
});

/** 通用成功响应 */
export const successOutputSchema = z.object({
  ok: z.literal(true).describe("是否成功"),
});

/**
 * 通用错误声明（oRPC v2：`.errors()` 的 key 是错误 code 本身，HTTP status 由
 * `errorStatusMap` 解析——OpenAPIHandler / OpenAPIGenerator 挂载处注入
 * `COMMON_ERROR_STATUS_MAP + BUSINESS_ERROR_STATUS_MAP`）。
 *
 * @remarks
 * v2 中未声明的 code 会被归为 unknown error（HTTP 500），因此声明必须覆盖
 * 全部 procedure 可能抛出的 code：`BAD_REQUEST` 由 oRPC 输入校验失败自动抛出
 * （v1 语义为 VALIDATION_ERROR），业务码由各域 procedure 抛出（§9.2）。
 * `message` 为默认文案，抛错时可覆盖。
 */
export const commonErrors = {
  BAD_REQUEST: { message: "输入校验失败" },
  // 运营位/富文本等业务规则校验（validateBannerWrite）——W10 迁移时发现的
  // 既有静默 500 缺陷：该码此前未声明，未声明 code 在 v2 降级为 unknown→500
  VALIDATION_ERROR: { message: "输入校验失败" },
  UNAUTHORIZED: { message: "未登录或凭证无效" },
  FORBIDDEN: { message: "权限不足" },
  NOT_FOUND: { message: "资源不存在（越权时模糊返回）" },
  CONFLICT: { message: "资源冲突" },
  RATE_LIMITED: { message: "触发限流" },
  INTERNAL_ERROR: { message: "服务器内部错误" },
  EMAIL_TAKEN: { message: "邮箱已被占用" },
  ROLE_IN_USE: { message: "角色仍有用户占用" },
  ORG_HAS_CHILDREN: { message: "组织存在子组织" },
  ORG_HAS_MEMBERS: { message: "组织仍有成员" },
  USER_DISABLED: { message: "账号已禁用" },
  PASSWORD_INCORRECT: { message: "密码错误" },
  SESSION_REVOKE_SELF: { message: "不能吊销当前会话" },
  KEY_REVOKED: { message: "API Key 已吊销" },
  KEY_EXPIRED: { message: "API Key 已过期" },
  EMAIL_CHANGE_CONFLICT: { message: "邮箱变更冲突" },
  DELETE_USER_LAST_AUTH: { message: "不能删除最后一种登录方式" },
  IMPERSONATE_SELF: { message: "不能伪装登录自己" },
  BATCH_TOO_LARGE: { message: "批量数量超限" },
  SELF_FORBIDDEN: { message: "不能对自身执行该操作" },
} as const;

/**
 * 业务错误码 → HTTP status 映射。
 *
 * @remarks
 * oRPC v2 起移除了 `ORPCError` 构造的显式 `status` 选项，HTTP status 统一由
 * `errorStatusMap`（OpenAPIHandler / OpenAPIGenerator 选项）从错误 code 解析；
 * 内置 code 由 `COMMON_ERROR_STATUS_MAP` 覆盖，业务码在此扩展（口径对齐 v1
 * 显式传值与契约 §9.2 语义：冲突 409 / 禁用 403 / 校验 400 / 凭证 401）。
 */
export const BUSINESS_ERROR_STATUS_MAP: Record<string, number> = {
  VALIDATION_ERROR: 400,
  EMAIL_TAKEN: 409,
  ROLE_IN_USE: 409,
  // v2 内置表只有 TOO_MANY_REQUESTS；项目契约 §9.1 码名 RATE_LIMITED 需在此显式
  // 映射，否则限流错误会被降级为 500（全量端点真实探测暴露）
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  ORG_HAS_CHILDREN: 409,
  ORG_HAS_MEMBERS: 409,
  USER_DISABLED: 403,
  PASSWORD_INCORRECT: 400,
  SESSION_REVOKE_SELF: 403,
  KEY_REVOKED: 409,
  KEY_EXPIRED: 401,
  EMAIL_CHANGE_CONFLICT: 409,
  DELETE_USER_LAST_AUTH: 409,
  IMPERSONATE_SELF: 400,
  BATCH_TOO_LARGE: 400,
  SELF_FORBIDDEN: 403,
};
