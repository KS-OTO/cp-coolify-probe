/**
 * 管理员重置用户两步验证（2FA）数据层。
 *
 * 仅删除目标用户的 twoFactor 行、关闭 users.twoFactorEnabled 并吊销全部会话，
 * 使目标必须重新登录并重新绑定验证器；不触碰口令、API Key 与组织关系。
 */
import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { twoFactor } from "@/db/schema/two-factor";
import { sessions, users } from "@/db/schema/users";

import { DELETED_BAN_REASON } from "./users-admin";

/** 重置结果（NOT_FOUND / DELETED / OK） */
export type ResetTwoFactorResult =
  | { ok: true; email: string | null }
  | { ok: false; code: "NOT_FOUND" | "DELETED" };

/**
 * 重置目标用户 2FA 并吊销会话（幂等：未绑定 2FA 也返回成功）。
 *
 * @param userId - 目标用户 ID
 * @returns 成功时返回目标邮箱（通知用）；不存在/已软删返回错误码
 */
export async function resetUserTwoFactor(userId: string): Promise<ResetTwoFactorResult> {
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: users.id, email: users.email, banReason: users.banReason })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!target) return { ok: false, code: "NOT_FOUND" } as const;
    if (target.banReason === DELETED_BAN_REASON) return { ok: false, code: "DELETED" } as const;

    await tx.delete(twoFactor).where(eq(twoFactor.userId, userId));
    await tx
      .update(users)
      .set({ twoFactorEnabled: false, updatedAt: new Date() })
      .where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    return { ok: true, email: target.email } as const;
  });
}
