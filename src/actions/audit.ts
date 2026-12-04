/**
 * 管理员审计日志 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/audit.ts：鉴权（authMiddleware）、
 * 权限（requirePermission("audit.view")）、校验（契约 loginLog/operationLog
 * ListQuerySchema）、审计均由 procedure 中间件链接管，本文件只做：
 *
 * - 入参透传（契约校验接管；兼容 query 形状）
 * - ORPCError → ActionResult 错误码映射
 */
"use server";

import { serverClient } from "@/lib/api/orpc.server";
import { contractInput } from "@/lib/contract/input";

import { toActionResult, type ActionResult } from "./action-result";

/**
 * 管理员获取登录日志分页列表（薄壳：serverClient.audit.loginLogs，入参透传）。
 *
 * @param input - 分页参数 + 可选 userId/result/startDate/endDate/ip 筛选
 * @returns 分页结果 { items, total, page, pageSize }
 */
export async function adminListLoginLogs(input: unknown): Promise<ActionResult> {
  try {
    const data = await serverClient.audit.loginLogs(
      contractInput<Parameters<typeof serverClient.audit.loginLogs>[0]>(input),
    );
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员获取操作日志分页列表（薄壳：serverClient.audit.operationLogs，入参透传）。
 *
 * @param input - 分页参数 + 可选 userId/operationType/startDate/endDate/resource 筛选
 * @returns 分页结果 { items, total, page, pageSize }
 */
export async function adminListOperationLogs(input: unknown): Promise<ActionResult> {
  try {
    const data = await serverClient.audit.operationLogs(
      contractInput<Parameters<typeof serverClient.audit.operationLogs>[0]>(input),
    );
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}
