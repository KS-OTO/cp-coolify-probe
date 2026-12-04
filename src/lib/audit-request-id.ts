/**
 * 审计请求关联 ID 解析（auth 钩子 / 插件钩子共用）。
 *
 * 优先使用路由入口写入 AsyncLocalStorage 的请求 ID，保证
 * `x-request-id` 响应头、`operation_logs.request_id` 与
 * `login_logs.request_id` 完全一致；无上下文时回退到合法 UUID 头或新 UUID。
 */
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/request-context";

/** 网关注入的请求 ID 头名 */
export const AUDIT_REQUEST_ID_HEADER = REQUEST_ID_HEADER;

/**
 * 从请求头解析审计请求 ID，缺省/非法时生成新 UUID。
 *
 * @param headers - 请求头（钩子上下文可缺省）
 * @returns 合法 UUID 字符串（永不空）
 */
export function resolveAuditRequestId(headers?: Headers | null): string {
  return resolveRequestId(headers);
}
