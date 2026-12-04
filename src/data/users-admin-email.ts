/**
 * 用户管理写操作（续）：A-49 管理员改邮箱（双通知 + 审计）。
 *
 * 自 users-admin.ts 拆分（≤500 行门）；共用事务原语在 users-admin.ts（@internal）。
 */
import { and, eq, ne } from "drizzle-orm";

import { AUDIT_OPERATION } from "@/data/audit-logs";
import { db } from "@/db";
import { users } from "@/db/schema/users";
import { sendTemplateEmail } from "@/lib/email/service";

import { DELETED_BAN_REASON, type LockedTarget, lockTarget, recordAdminAudit } from "./users-admin";

/** 管理员改邮箱入参 */
export interface AdminChangeUserEmailInput {
  targetUserId: string;
  /** 新邮箱（本层再归一一次 trim+lowercase，与官方 `/admin/update-user` 同语义） */
  newEmail: string;
  operator: { id: string; name?: string | null };
  ip?: string | null;
}

/** 改邮箱结果（EMAIL_TAKEN 事务内判定；双通知为提交后尽力而为） */
export type AdminChangeUserEmailResult =
  | {
      ok: true;
      userId: string;
      oldEmail: string | null;
      newEmail: string;
      /** 旧邮箱告警通知结果（A-49 双通知之一） */
      oldNotified: boolean;
      /** 新邮箱告知通知结果（A-49 双通知之二） */
      newNotified: boolean;
    }
  | { ok: false; code: "NOT_FOUND" | "DELETED" | "EMAIL_TAKEN" };

/** 改邮箱事务结局 */
type AdminChangeEmailOutcome =
  | { status: "NOT_FOUND" }
  | { status: "REJECTED"; code: "DELETED" | "EMAIL_TAKEN" }
  | { status: "APPLIED"; target: LockedTarget };

/**
 * 管理员修改用户邮箱（A-49：邮箱丢失时的运营生命线）。
 *
 * @remarks
 * 替代 better-auth 原生 `/admin/update-user`（W1 端点白名单已关闭）。与官方一致
 * 的语义：新邮箱置 `emailVerified=false`——**不绕过** emailVerified，新地址由用户
 * 自行走验证流程；旧地址保留为本事务读的投影用于告警。墓碑目标拒绝。
 *
 * 提交后向旧/新两个地址各发一封 `email_changed`：`auth_email_events.scenario` 的
 * CHECK 约束暂不含 `email_changed`（src/db/schema/email.ts:65），故走 admin 源
 * 直投 + 投递日志（`sendTemplateEmail`），不入 outbox；W6 扩白名单后可切。
 * 投递失败不回滚变更，结果码上送 UI。
 */
export async function adminChangeUserEmail(
  input: AdminChangeUserEmailInput,
): Promise<AdminChangeUserEmailResult> {
  const newEmail = input.newEmail.trim().toLowerCase();
  const written = await db.transaction(async (tx): Promise<AdminChangeEmailOutcome> => {
    const target = await lockTarget(tx, input.targetUserId);
    if (!target) return { status: "NOT_FOUND" };
    if (target.banReason === DELETED_BAN_REASON) return { status: "REJECTED", code: "DELETED" };
    const [clash] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, newEmail), ne(users.id, input.targetUserId)))
      .limit(1);
    if (clash) return { status: "REJECTED", code: "EMAIL_TAKEN" };
    await tx
      .update(users)
      .set({ email: newEmail, emailVerified: false, updatedAt: new Date() })
      .where(eq(users.id, input.targetUserId));
    return { status: "APPLIED", target };
  });

  if (written.status === "NOT_FOUND") return { ok: false, code: "NOT_FOUND" };
  if (written.status === "REJECTED") return { ok: false, code: written.code };

  const { target } = written;
  await recordAdminAudit(
    AUDIT_OPERATION.USER_CHANGE_EMAIL,
    input,
    "管理员修改用户邮箱（新旧邮箱已通知）",
  );

  const notify = async (recipient: string | null): Promise<boolean> => {
    if (!recipient) return false;
    try {
      const result = await sendTemplateEmail({
        source: "admin",
        scenario: "email_changed",
        recipient,
        ...(target.locale ? { locale: target.locale } : {}),
        variables: { oldEmail: target.email ?? "", newEmail },
      });
      return result.ok;
    } catch {
      return false;
    }
  };
  const [oldNotified, newNotified] = await Promise.all([notify(target.email), notify(newEmail)]);
  return {
    ok: true,
    userId: input.targetUserId,
    oldEmail: target.email,
    newEmail,
    oldNotified,
    newNotified,
  };
}
