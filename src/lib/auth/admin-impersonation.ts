/**
 * 管理员「以该用户身份进入」（impersonation）单一入口。
 *
 * 用户故事：作为平台管理员，我需要从用户列表临时以目标用户身份进入控制台排查
 * 问题，结束后由 better-auth 的 impersonation 会话机制回退。
 *
 * 与 `@better-auth-ui/react` 的 `impersonateAdminUserOptions` 等价（同一
 * `/admin/impersonate-user` 端点 + better-auth admin 插件），但本函数无 React
 * 依赖，供自研管列表页复用；端点鉴权（admin 角色）由 better-auth 服务端接管，
 * 服务端记录 impersonation 审计。
 *
 * @remarks
 * 入参只有目标用户 ID；cookie / 会话切换由 better-auth 客户端完成。
 */
import { authClient } from "@/lib/auth/client";

/** 身份切换结果（成功 / 失败统一形状，调用方不需要 try/catch） */
export type ImpersonationResult = { ok: true } | { ok: false; message: string };

/**
 * 以指定用户身份登录（管理员专用）。
 *
 * @param userId - 目标用户 ID
 * @returns 成功标记；失败时带服务端错误文案（空串表示无文案，由调用方兜底）
 */
export async function impersonateUserAsAdmin(userId: string): Promise<ImpersonationResult> {
  try {
    const result = await authClient.admin.impersonateUser({ userId });
    if (result.error) {
      return { ok: false, message: result.error.message ?? "" };
    }
    return { ok: true };
  } catch (error) {
    // better-auth 客户端在 throw 模式下以异常报错，统一收敛为失败结果
    return { ok: false, message: error instanceof Error ? error.message : "" };
  }
}
