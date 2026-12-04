/**
 * OAuth 判定查询（v2.2 契约 §3.1，oauth-hooks/role-login-guard 装配）。
 *
 * 从 src/data/users.ts 拆分（单文件 ≤500 行门禁）：OAuth 判定专用查询独立成模块。
 */
import "server-only";
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { accounts, users } from "@/db/schema/users";

// ─── OAuth 判定查询（v2.2 契约 §3.1，oauth-hooks 装配） ─────────────

/**
 * 按用户查全部 OAuth 绑定（已绑定用户判定用，v2.2.5）。
 *
 * @param userId - 用户 ID
 * @returns 绑定列表（provider/accountId/banned）
 */
export async function findBoundAccounts(
  userId: string,
): Promise<Array<{ providerId: string; accountId: string; banned: boolean }>> {
  const rows = await db
    .select({
      providerId: accounts.providerId,
      accountId: accounts.accountId,
      banned: users.banned,
    })
    .from(accounts)
    .innerJoin(users, eq(accounts.userId, users.id))
    .where(eq(accounts.userId, userId));
  return rows;
}

/**
 * 按 provider + accountId（sub）查已绑定用户（OAuth 判定用）。
 *
 * @param providerId - 提供方
 * @param accountId - 第三方账号 ID
 * @returns 用户 ID + banned 状态；未绑定返回 null
 */
export async function findBoundUser(
  providerId: string,
  accountId: string,
): Promise<{ id: string; banned: boolean } | null> {
  const [row] = await db
    .select({ id: users.id, banned: users.banned })
    .from(accounts)
    .innerJoin(users, eq(accounts.userId, users.id))
    .where(and(eq(accounts.providerId, providerId), eq(accounts.accountId, accountId)))
    .limit(1);
  return row ?? null;
}

/**
 * 按唯一字段查已有用户（OAuth 唯一字段冲突检查用）。
 *
 * @param field - email / id（id=第三方 sub，查 accounts.account_id）。
 *   A-58:users.phone 幽灵列已删除,phone 不再是合法唯一字段(运行时校验见
 *   oauth-login.ts checkUniqueFields,schema 层见 oauth-provider.ts 枚举)。
 * @param value - 字段值
 * @param providerId - 来源提供方（field=id 时必传：accounts 唯一索引为
 *   provider_id+account_id，跨 provider 同 sub 不得误判为冲突目标，OCR-H6）
 * @returns 用户 ID + banned 状态；未命中返回 null
 */
export async function findUserByUniqueField(
  field: "email" | "id",
  value: string,
  providerId?: string,
): Promise<{ id: string; banned: boolean } | null> {
  if (field === "id") {
    const [row] = await db
      .select({ id: users.id, banned: users.banned })
      .from(accounts)
      .innerJoin(users, eq(accounts.userId, users.id))
      .where(
        providerId
          ? and(eq(accounts.providerId, providerId), eq(accounts.accountId, value))
          : eq(accounts.accountId, value),
      )
      .limit(1);
    return row ?? null;
  }
  const column = users.email;
  const [row] = await db
    .select({ id: users.id, banned: users.banned })
    .from(users)
    .where(eq(column, value))
    .limit(1);
  return row ?? null;
}

/**
 * OAuth 登录写回（契约 C9：role/external_role/external_role_provider 快照刷新）。
 *
 * @param userId - 用户 ID
 * @param role - 判定本地角色
 * @param externalRole - 外部角色名（无角色源为 null）
 * @param providerId - 来源提供方
 */
export async function updateOAuthLoginSnapshot(
  userId: string,
  role: string,
  externalRole: string | null,
  providerId: string | null,
): Promise<void> {
  await db
    .update(users)
    .set({
      role,
      externalRole,
      externalRoleProvider: externalRole ? providerId : null,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}
