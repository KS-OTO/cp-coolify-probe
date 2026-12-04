/**
 * 用户登录标识查询（username 注册/登录守卫专用）。
 *
 * 从 `users.ts` 拆出以守住单文件行数门；只读、无副作用。
 */
import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { roles, users } from "@/db/schema";

/** 按 username 查重（注册 username 模式；调用方先小写归一）。 */
export async function getUserByUsername(username: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  return row !== undefined;
}

/** 按 username 查角色启用状态（/sign-in/username 角色禁用拦截）。 */
export async function getUserByUsernameRoleStatus(
  username: string,
): Promise<{ email: string | null; roleEnabled: boolean } | null> {
  const [row] = await db
    .select({ email: users.email, roleEnabled: roles.enabled })
    .from(users)
    .leftJoin(roles, eq(users.role, roles.name))
    .where(eq(users.username, username))
    .limit(1);
  if (!row) return null;
  return { email: row.email ?? null, roleEnabled: row.roleEnabled ?? true };
}
