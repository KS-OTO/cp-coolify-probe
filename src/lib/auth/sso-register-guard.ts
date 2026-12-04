/**
 * SSO provider 注册收紧：仅平台 admin 或组织 owner/admin 可创建。
 *
 * @remarks 从 role-login-guard.ts 拆出（qlty 文件复杂度门禁）；禁止普通登录用户创建个人 provider。
 */
import { APIError } from "better-auth";

import { asRecord } from "@/lib/json";

/**
 * SSO provider 注册收紧：仅平台 admin 或组织 owner/admin 可创建；
 * 禁止普通登录用户创建个人 provider（官方默认全部登录用户可注册）。
 *
 * @param body - /sso/register 请求体
 */
// oxlint-disable-next-line complexity -- 角色/组织/成员判定为线性分支，拆分反而分散安全语义
export async function assertSsoRegisterAllowed(body: unknown): Promise<void> {
  const { getCachedSession } = await import("@/lib/auth/cached-session");
  const session = await getCachedSession();
  if (!session?.user) throw new APIError("UNAUTHORIZED", { message: "请先登录" });
  if (asRecord(session.user).role === "admin") return;

  const organizationId =
    body && typeof body === "object" && "organizationId" in body
      ? (body as { organizationId?: unknown }).organizationId
      : undefined;
  if (typeof organizationId !== "string" || organizationId.length === 0) {
    throw new APIError("FORBIDDEN", { message: "仅组织所有者或管理员可创建 SSO 提供方" });
  }
  const [{ db }, { memberTable }, { eq, and }] = await Promise.all([
    import("@/db"),
    import("@/db/schema"),
    import("drizzle-orm"),
  ]);
  const [member] = await db
    .select({ role: memberTable.role })
    .from(memberTable)
    .where(
      and(eq(memberTable.organizationId, organizationId), eq(memberTable.userId, session.user.id)),
    )
    .limit(1);
  const roles = new Set((member?.role ?? "").split(",").map((role) => role.trim()));
  if (!roles.has("owner") && !roles.has("admin")) {
    throw new APIError("FORBIDDEN", { message: "仅组织所有者或管理员可创建 SSO 提供方" });
  }
}
