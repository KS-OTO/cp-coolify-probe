/**
 * Server Action 层审计共享函数（A5 多角色审查：7 个 action 的重复实现收敛）。
 *
 * 原每个 action 各复制一份「getCachedSession + headers + resolveClientIp +
 * insertOperationLog + 静默 catch」——行为一致但维护漂移（如 S4 改 targetId
 * 归属时需同步 7 处）。统一后审计口径只此一处。
 *
 * @remarks
 * - 失败静默（审计写入失败不应阻断业务操作，与登录审计同口径）
 * - 操作者默认取当前会话（getCachedSession 请求级缓存，与守卫共享）
 * - middlewares 的 oRPC 通道审计（writeAuditRecord）上下文不同
 *   （context.user/context.ip），保持独立实现，不强行合并
 */
import "server-only";
import { headers } from "next/headers";

import { getCachedSession } from "@/lib/auth/cached-session";
import { resolveClientIp } from "@/lib/utils/ip";

/**
 * 写入操作审计日志（失败静默）。
 *
 * @param operationType - 操作类型（CREATE/UPDATE/DELETE/LOGIN/LOGOUT 等）
 * @param targetResource - 目标资源（user/role/organization/oauth-provider...）
 * @param targetId - 目标资源 ID（可为空）
 * @param summary - 操作摘要（中文，展示于审计页）
 */
export async function recordAudit(
  operationType: string,
  targetResource: string,
  targetId: string | undefined,
  summary: string,
): Promise<void> {
  try {
    const { insertOperationLog } = await import("@/data/audit-logs");
    const hdrs = await headers();
    const session = await getCachedSession();
    await insertOperationLog({
      userId: session?.user?.id,
      userName: session?.user?.name,
      operationType,
      targetResource,
      targetId,
      summary,
      ip: resolveClientIp(hdrs) ?? undefined,
    });
  } catch {
    // 审计日志写入失败不应阻断业务操作
  }
}
