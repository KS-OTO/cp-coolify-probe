/**
 * 权限守卫中间件（issue #114）。
 *
 * 权限点以 contract description 的「权限：<point>」为单一来源；显式参数仅作
 * 测试/临时 procedure 的 fallback。所有校验（限流、banned、API Key 子集、RBAC）
 * 与迁移前保持一致。
 */
import { ORPCError, os } from "@orpc/server";

import { keyAllowsPermission } from "@/lib/auth/api-key-server-plugin";
import { AUTHENTICATED_PERMISSION } from "@/lib/auth/permission-catalog";
import { hasPermission } from "@/lib/auth/permissions";
import type { Context } from "@/server/context";
import { permissionOfProcedure } from "@/server/contracts/permissions";

import { checkRateLimit } from "./rate-limit";
import { assertTwoFactorEnrollment } from "./two-factor-gate";

const base = os.$context<Context>();

/**
 * 校验已认证用户的 RBAC / API Key 子集 / banned / 2FA。
 *
 * @param context - 请求上下文（必须已有 user）
 * @param requiredPermission - 目录内的 RBAC 权限点
 * @param procedure - 用于 2FA 策略路径匹配
 */
async function assertRbacAccess(
  context: Context,
  requiredPermission: string,
  procedure: unknown,
): Promise<void> {
  const userId = context.user!.id;
  const { getProfile } = await import("@/data/profile");
  const profile = await getProfile(userId);
  if (!profile || profile.banned) {
    throw new ORPCError("UNAUTHORIZED", { message: "账号不可用" });
  }
  if (
    context.authType === "api-key" &&
    !keyAllowsPermission(context.keyPermissions, requiredPermission)
  ) {
    throw new ORPCError("FORBIDDEN", { message: "API Key 权限不足" });
  }
  const role = profile.role ?? "user";
  if (!(await hasPermission(role, requiredPermission))) {
    throw new ORPCError("FORBIDDEN", { message: "权限不足" });
  }
  await assertTwoFactorEnrollment(userId, procedure);
}

/**
 * 权限守卫中间件工厂。
 *
 * @param permission - 可选权限点（缺省从 contract meta description 读取）
 * @returns 权限中间件（挂到 procedure 的 `.use()`）
 */
export function requirePermission(permission?: string) {
  return base.middleware(async ({ context, next, procedure }) => {
    if (context.signal?.aborted) {
      throw new ORPCError("TIMEOUT", { message: "请求处理超时，请稍后重试" });
    }
    const requiredPermission = permissionOfProcedure(procedure) ?? permission;
    if (!requiredPermission) {
      throw new ORPCError("INTERNAL_ERROR", { message: "未声明权限点" });
    }
    if (!context.user) {
      throw new ORPCError("UNAUTHORIZED", { message: "请先登录" });
    }
    // 登录级权限点不是 RBAC 权限：只要会话/Key 有效即可通过。
    // 避免普通角色因目录中没有 "authenticated" 而被误判 403。
    if (requiredPermission === AUTHENTICATED_PERMISSION) {
      await checkRateLimit(context.user.id, context.ip, context.resHeaders);
      return next();
    }
    await assertRbacAccess(context, requiredPermission, procedure);
    return next();
  });
}
