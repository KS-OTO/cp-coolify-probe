"use server";

import { toActionResult, type ActionResult } from "@/actions/action-result";
import { serverClient } from "@/lib/api/orpc.server";

/**
 * 管理员读取目标用户的会话列表（官方 admin 通道）。
 *
 * @remarks Phase 3：数据源为 `users.sessions` procedure（内部走官方
 * `auth.api.listUserSessions`）。返回项含 `impersonatedBy` 与 IP；会话令牌
 * 只存在于服务端，绝不下发客户端。
 *
 * 放置位置说明：与详情页同目录的 Server Action（页面为 Client Component，
 * 不可直接 import server-only 的 oRPC 客户端）。
 *
 * @param userId - 目标用户 ID
 * @returns 会话列表信封
 */
export async function adminListUserSessions(userId: string): Promise<ActionResult> {
  try {
    const sessions = await serverClient.users.sessions({ id: userId });
    return { ok: true, data: sessions };
  } catch (error) {
    return toActionResult(error, "查询会话失败");
  }
}

/**
 * 管理员吊销目标用户的一个会话。
 *
 * @remarks 输入仅会话 ID；procedure 在服务端按 ID 取令牌后调用官方
 * `auth.api.revokeUserSession`（令牌不进入浏览器状态/网络响应）。
 *
 * @param input - 目标用户 ID 与会话 ID
 * @returns 吊销结果信封
 */
export async function adminRevokeUserSession(input: {
  userId: string;
  sessionId: string;
}): Promise<ActionResult> {
  try {
    const result = await serverClient.users.revokeSession({
      id: input.userId,
      sessionId: input.sessionId,
    });
    return { ok: true, data: result };
  } catch (error) {
    return toActionResult(error, "吊销会话失败");
  }
}
