/**
 * Server Action 薄壳公共返回契约（W13-c B1 迁移配套）。
 *
 * 用户故事：作为 UI 组件，我希望所有 Server Action 返回统一的成功/失败
 * 信封，以便用同一套 useActionState 消费逻辑处理全部管理端操作。
 *
 * @remarks
 * - B1 迁移后 actions 为 oRPC 薄壳：ORPCError 由本模块单点映射为 ActionResult
 * - PASS_THROUGH_CODES：这些 code 的 message 原样上送（模糊化已在 procedure 层保证）；
 *   其余码（含未声明 typo）归一 INTERNAL_ERROR，不泄露内部细节
 * - 契约统一后旧自定义码退役：LAST_ADMIN/SELF_FORBIDDEN → CONFLICT/FORBIDDEN，
 *   VALIDATION_ERROR → BAD_REQUEST（oRPC v2 语义）
 */
import { ORPCError } from "@orpc/server";

import { displayText } from "@/lib/text";

/** Server Action 统一返回信封（data 类型按域指定，默认 unknown） */
export interface ActionResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string };
}

/**
 * 透传白名单：这些 code 的错误原样上送客户端。
 *
 * 静态字符串键查找表 → Record（项目规则 ts-set-map）。
 */
export const PASS_THROUGH_CODES: Readonly<Record<string, true>> = {
  BAD_REQUEST: true,
  VALIDATION_ERROR: true,
  UNAUTHORIZED: true,
  FORBIDDEN: true,
  NOT_FOUND: true,
  CONFLICT: true,
  RATE_LIMITED: true,
};

/**
 * ORPCError → ActionResult 单点映射（薄壳 catch 收口）。
 *
 * @param e - 捕获的异常（ORPCError 或未知错误）
 * @param fallbackMessage - 未知错误的对外模糊文案
 * @returns ActionResult 失败信封
 */
export function toActionResult(e: unknown, fallbackMessage: string): ActionResult<never> {
  const code = displayText(e instanceof ORPCError ? e.code : undefined);
  if (e instanceof ORPCError && PASS_THROUGH_CODES[code]) {
    return { ok: false, error: { code, message: displayText(e.message, fallbackMessage) } };
  }
  return { ok: false, error: { code: "INTERNAL_ERROR", message: fallbackMessage } };
}
