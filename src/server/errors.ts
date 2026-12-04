/**
 * oRPC 错误工厂与错误码白名单（W10 / 契约 §9.1 全局码 + §9.2 业务码）。
 *
 * 用户故事：作为全栈工程师，我希望错误码只在白名单内可抛、message 单源维护，
 * 以便"typo code 运行时静默降级 unknown→500"在类型层被拦截（US-API-05）。
 *
 * @remarks
 * - `ORPC_ERROR_CODES` 是错误码唯一白名单；`error()` 工厂泛型受其约束
 * - 每个 code 的工厂持有默认 message（契约 §9.1/§9.2 文案），调用点可覆盖
 * - 新增错误码流程：白名单 + 工厂 + 业务契约约定.md §9 三处同步
 * - `.errors()` 契约声明仍由 schemas/common.ts 的 commonErrors 承担
 */
import { error } from "@orpc/server";

/** 错误码白名单（硬约束：工厂键集合 = 可抛集合） */
export const ORPC_ERROR_CODES = [
  "BAD_REQUEST",
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "EMAIL_TAKEN",
  "ROLE_IN_USE",
  "ORG_HAS_CHILDREN",
  "ORG_HAS_MEMBERS",
  "USER_DISABLED",
  "PASSWORD_INCORRECT",
  "SESSION_REVOKE_SELF",
  "KEY_REVOKED",
  "KEY_EXPIRED",
  "EMAIL_CHANGE_CONFLICT",
  "DELETE_USER_LAST_AUTH",
  "IMPERSONATE_SELF",
  "BATCH_TOO_LARGE",
  "SELF_FORBIDDEN",
] as const;

/** 错误工厂映射（key = 错误码；value = 带 code 约束与默认 message 的工厂） */
export const errorFactories = {
  BAD_REQUEST: error("BAD_REQUEST", { message: "输入校验失败" }),
  // 运营位/富文本等业务规则校验失败（validateBannerWrite 主动抛出）
  VALIDATION_ERROR: error("VALIDATION_ERROR", { message: "输入校验失败" }),
  UNAUTHORIZED: error("UNAUTHORIZED", { message: "未登录或凭证无效" }),
  FORBIDDEN: error("FORBIDDEN", { message: "权限不足" }),
  NOT_FOUND: error("NOT_FOUND", { message: "资源不存在（越权时模糊返回）" }),
  CONFLICT: error("CONFLICT", { message: "资源冲突" }),
  RATE_LIMITED: error("RATE_LIMITED", { message: "请求过于频繁，请稍后再试" }),
  INTERNAL_ERROR: error("INTERNAL_ERROR", { message: "服务器内部错误" }),
  EMAIL_TAKEN: error("EMAIL_TAKEN", { message: "邮箱已被占用" }),
  ROLE_IN_USE: error("ROLE_IN_USE", { message: "角色仍有用户占用" }),
  ORG_HAS_CHILDREN: error("ORG_HAS_CHILDREN", { message: "组织存在子组织" }),
  ORG_HAS_MEMBERS: error("ORG_HAS_MEMBERS", { message: "组织仍有成员" }),
  USER_DISABLED: error("USER_DISABLED", { message: "账号已禁用" }),
  PASSWORD_INCORRECT: error("PASSWORD_INCORRECT", { message: "密码错误" }),
  SESSION_REVOKE_SELF: error("SESSION_REVOKE_SELF", { message: "不能吊销当前会话" }),
  KEY_REVOKED: error("KEY_REVOKED", { message: "API Key 已吊销" }),
  KEY_EXPIRED: error("KEY_EXPIRED", { message: "API Key 已过期" }),
  EMAIL_CHANGE_CONFLICT: error("EMAIL_CHANGE_CONFLICT", { message: "邮箱变更冲突" }),
  DELETE_USER_LAST_AUTH: error("DELETE_USER_LAST_AUTH", { message: "不能删除最后一种登录方式" }),
  IMPERSONATE_SELF: error("IMPERSONATE_SELF", { message: "不能伪装登录自己" }),
  BATCH_TOO_LARGE: error("BATCH_TOO_LARGE", { message: "批量数量超限" }),
  SELF_FORBIDDEN: error("SELF_FORBIDDEN", { message: "不能对自身执行该操作" }),
} as const;
