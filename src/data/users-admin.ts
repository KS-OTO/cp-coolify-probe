/* oxlint-disable max-lines -- 单条/批量/审计共享同一事务语义，拆分割裂守卫与写路径 */
import { and, eq, isNull } from "drizzle-orm";

/**
 * 用户管理守卫化写操作（体验审查 P2-2/P2-3 修缮 + W7 `admin-ops`）
 *
 * - `setUserBannedTx`：禁用与凭证吊销事务原子化（红线 10 双通道一致）
 * - `updateUserRoleGuarded` / `deleteUserGuarded`：LAST_ADMIN 判定与写操作同事务
 *   内完成（SELECT ... FOR UPDATE），消除「检查-更新」TOCTOU 窗口
 * - `adminResetPassword`（A-17/A-18/A-37）：管理员重置密码专用事务——原生
 *   `/admin/set-user-password` 由 W1 端点白名单关闭，本模块是唯一写路径
 * - `adminChangeUserEmail`（A-49）：管理员改邮箱（双通知 + 审计），不绕过
 *   `emailVerified` 语义
 * - `batchUpdateUserRolesTx` / `batchSetUsersBannedTx` / `batchDeleteUsersTx`
 *   （A-23）：全或无事务，逐条复用与单条路径**同一套**守卫原语
 *
 * 锁序约定：目标行 → admin 候选集（单条与批量同序，防死锁；OCR-H7）。
 */
import { generateId } from "@better-auth/core/utils/id";

import { AUDIT_OPERATION, insertOperationLog, observeAuditWriteFailure } from "@/data/audit-logs";
import { cancelActiveSubscriptions } from "@/data/billing-cancel";
import { insertAuthEmailEvent } from "@/data/email";
import { db } from "@/db";
import { entitlementProjection } from "@/db/schema/billing";
import { deviceSessions } from "@/db/schema/devices";
import { identityRevocations } from "@/db/schema/identity-revocations";
import { accounts, users } from "@/db/schema/users";

import { revokeUserCredentials } from "./users";

/** drizzle 事务句柄（与 `db.transaction` 回调参数同型） */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** 软删墓碑标记（`banReason` 值，DELETED 终态不可变；契约 §6.1 / F10） */
export const DELETED_BAN_REASON = "deleted";

/** better-auth 本地凭证 provider 标识 */
export const CREDENTIAL_PROVIDER = "credential";

/** 守卫化写操作的统一结果（NOT_FOUND / LAST_ADMIN 在事务内判定，防 TOCTOU） */
export type GuardedWriteResult = { ok: true } | { ok: false; code: "NOT_FOUND" | "LAST_ADMIN" };

/** 管理员代建用户入参（密码哈希由调用方经 better-auth context.password.hash 生成） */
export interface CreateUserByAdminInput {
  email: string;
  name: string;
  role: string;
  /** better-auth 兼容 scrypt 哈希（salt:hash，hex） */
  passwordHash: string;
  /**
   * 首登强制改密标记（A-37）。管理员代建号=口令由他人设定，默认 true；
   * 自助注册不经本函数。
   */
  mustChangePassword?: boolean;
}

/**
 * 管理员代建用户（事务化：users + credential accounts 两行原子写入）。
 *
 * @remarks
 * 替代 better-auth 原生 `/admin/create-user`（该通道经 W1 端点白名单禁用——
 * 原生端点绕过角色目录校验与写审计）。email 唯一冲突抛 `unique` 关键字错误，
 * 由调用方转换为 409 CONFLICT。口令由管理员代设 → `mustChangePassword` 默认
 * true，用户首登强制改密（A-37），清除见 `setMustChangePassword`。
 */
export async function createUserByAdminTx(input: CreateUserByAdminInput): Promise<{ id: string }> {
  const id = generateId();
  return db.transaction(async (tx) => {
    await tx.insert(users).values({
      id,
      email: input.email,
      name: input.name,
      role: input.role,
      emailVerified: true,
      banned: false,
      mustChangePassword: input.mustChangePassword ?? true,
    });
    await tx.insert(accounts).values({
      id: generateId(),
      accountId: id,
      providerId: CREDENTIAL_PROVIDER,
      userId: id,
      password: input.passwordHash,
    });
    return { id };
  });
}

// ─── 事务内共用原语（A-23：单条与批量同一实现，杜绝两路径不变量漂移） ───

/** 事务内锁定的目标行投影（全部写守卫的判定输入） */
export interface LockedTarget {
  id: string;
  role: string;
  banned: boolean;
  banReason: string | null;
  email: string | null;
  locale: string | null;
}

/** 守卫写路径需要的目标列投影（lockTarget / batch 锁定共用同一 select 形状） */
export const lockedTargetColumns = {
  id: users.id,
  role: users.role,
  banned: users.banned,
  banReason: users.banReason,
  email: users.email,
  locale: users.locale,
};

/** 目标行 FOR UPDATE（锁序第 1 位） */
export async function lockTarget(tx: Tx, userId: string): Promise<LockedTarget | null> {
  const [row] = await tx
    .select(lockedTargetColumns)
    .from(users)
    .where(eq(users.id, userId))
    .for("update");
  return row ?? null;
}

/** 有效 admin 集 FOR UPDATE（锁序第 2 位；按 id 升序保证全局锁序一致） */
export async function lockActiveAdminIds(tx: Tx): Promise<string[]> {
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "admin"), eq(users.banned, false)))
    .orderBy(users.id)
    .for("update");
  return admins.map((admin) => admin.id);
}

/** 事务内 LAST_ADMIN 判定（目标为有效 admin 且 admin 集 ≤1 → 拒绝） */
export async function assertNotLastAdmin(
  tx: Tx,
  target: { role: string; banned: boolean },
): Promise<boolean> {
  if (target.role !== "admin" || target.banned) return true;
  const admins = await lockActiveAdminIds(tx);
  return admins.length > 1;
}

/** 批量操作意图（决定 LAST_ADMIN 的「失去有效 admin」判定口径与写入方式） */
export type BatchIntent =
  | { kind: "role"; role: string }
  | { kind: "ban"; disabled: boolean; reason?: string | undefined }
  | { kind: "delete" };

/** 本条目标是否会因该操作失去「有效 admin」身份（A-23 批量 LAST_ADMIN 口径） */
export function losesActiveAdmin(target: LockedTarget, intent: BatchIntent): boolean {
  if (target.role !== "admin" || target.banned) return false;
  if (intent.kind === "delete") return true;
  if (intent.kind === "ban") return intent.disabled;
  return intent.role !== "admin";
}

/** 写角色（不含守卫） */
export async function writeRoleTx(tx: Tx, userId: string, role: string): Promise<void> {
  await tx.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, userId));
}

/**
 * 计算封禁到期时间（禁用 + 合法正数时长 → now + 秒；否则永久封禁）。
 *
 * @param disabled - 是否禁用
 * @param banExpiresIn - 封禁时长（秒）
 * @returns 到期时间或 null（永久）
 */
function resolveBanExpires(disabled: boolean, banExpiresIn?: number): Date | null {
  if (!disabled || typeof banExpiresIn !== "number") return null;
  if (!Number.isFinite(banExpiresIn) || banExpiresIn <= 0) return null;
  return new Date(Date.now() + banExpiresIn * 1000);
}

/**
 * 写启用/禁用；禁用即吊销凭证（红线 10：禁用与吊销同事务）。
 *
 * @param tx - 事务句柄
 * @param userId - 目标用户
 * @param disabled - true=禁用
 * @param reason - 封禁原因（禁用时落库；启用时强制清空）
 * @param banExpiresIn - 封禁时长（秒）；缺省/非法 ⇒ 永久封禁（ban_expires 置空）。
 *   到期由官方 admin 插件在会话创建钩子内自动解封（routes.mjs 会话钩子）。
 */
export async function writeBannedTx(
  tx: Tx,
  userId: string,
  disabled: boolean,
  reason?: string,
  banExpiresIn?: number,
): Promise<void> {
  await tx
    .update(users)
    .set({
      banned: disabled,
      banReason: disabled ? (reason ?? null) : null,
      banExpires: resolveBanExpires(disabled, banExpiresIn),
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
  if (disabled) {
    const now = new Date();
    await tx.delete(identityRevocations).where(eq(identityRevocations.userId, userId));
    await tx.insert(identityRevocations).values({
      userId,
      reason: reason ?? "banned",
      revokedAt: now,
      expiresAt: resolveBanExpires(disabled, banExpiresIn),
    });
    await revokeUserCredentials(userId, tx);
    await tx
      .update(deviceSessions)
      .set({ revokedAt: now, revokedReason: "banned" })
      .where(and(eq(deviceSessions.accountId, userId), isNull(deviceSessions.revokedAt)));
  } else {
    await tx.delete(identityRevocations).where(eq(identityRevocations.userId, userId));
  }
}

/** 写软删（禁用 + 匿名化 + 吊销；accounts 行保留作 OAuth 墓碑，红蓝对抗 P0-1） */
export async function writeDeleteTx(tx: Tx, userId: string): Promise<void> {
  await tx
    .update(users)
    .set({
      banned: true,
      banReason: DELETED_BAN_REASON,
      email: `deleted-${userId.slice(0, 8)}@deleted.local`,
      name: "已删除用户",
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
  await revokeUserCredentials(userId, tx);
  await tx
    .update(deviceSessions)
    .set({ revokedAt: new Date(), revokedReason: "deleted" })
    .where(and(eq(deviceSessions.accountId, userId), isNull(deviceSessions.revokedAt)));
  await cancelActiveSubscriptions(userId, tx);
  await tx
    .update(entitlementProjection)
    .set({ tier: "free", source: "default", validUntil: null, updatedAt: new Date() })
    .where(eq(entitlementProjection.userId, userId));
  await tx.delete(identityRevocations).where(eq(identityRevocations.userId, userId));
  await tx.insert(identityRevocations).values({
    userId,
    reason: "deleted",
    revokedAt: new Date(),
    expiresAt: null,
  });
}

/**
 * 写本地凭证口令（官方 `setUserPassword` 路由等价语义：有 credential 行则改，
 * 无则建——OAuth-only 用户由此获得一次性密码登录能力）。
 */
export async function writeCredentialTx(
  tx: Tx,
  userId: string,
  passwordHash: string,
): Promise<void> {
  const [credential] = await tx
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, CREDENTIAL_PROVIDER)))
    .for("update");
  const now = new Date();
  if (credential) {
    await tx
      .update(accounts)
      .set({ password: passwordHash, updatedAt: now })
      .where(eq(accounts.id, credential.id));
    return;
  }
  await tx.insert(accounts).values({
    id: generateId(),
    accountId: userId,
    providerId: CREDENTIAL_PROVIDER,
    userId,
    password: passwordHash,
  });
}

/** 审计落库（提交后尽力而为；失败计数观测，不阻断业务——A-63 同口径） */
export async function recordAdminAudit(
  operationType: string,
  input: {
    operator: { id: string; name?: string | null };
    targetUserId: string;
    ip?: string | null;
  },
  summary: string,
): Promise<void> {
  try {
    await insertOperationLog({
      userId: input.operator.id,
      ...(input.operator.name ? { userName: input.operator.name } : {}),
      operationType,
      targetResource: "user",
      targetId: input.targetUserId,
      summary,
      ...(input.ip ? { ip: input.ip } : {}),
    });
  } catch (error) {
    observeAuditWriteFailure(`operation-log:${operationType}`, error);
  }
}

// ─── 单条守卫入口 ───

/**
 * 守卫化软删除（事务内完成，P2-3 TOCTOU 修复）。
 *
 * 事务内 SELECT ... FOR UPDATE 锁定目标行与 admin 候选集，随后判定 LAST_ADMIN
 * 并执行软删 + 凭证吊销——并发降权/删除最后一个管理员时，第二个事务阻塞到前
 * 一个提交后再计数，不再读到过期快照。
 *
 * @param userId - 用户 ID
 * @returns NOT_FOUND（目标不存在）/ LAST_ADMIN（最后一个有效 admin）或成功
 */
export async function deleteUserGuarded(userId: string): Promise<GuardedWriteResult> {
  const result = await db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    if (!target) return { ok: false as const, code: "NOT_FOUND" as const };
    if (!(await assertNotLastAdmin(tx, target))) {
      return { ok: false as const, code: "LAST_ADMIN" as const };
    }
    await writeDeleteTx(tx, userId);
    return { ok: true as const };
  });
  if (result.ok) {
    // 软删同样要清对象（本地头像等）；失败只告警，不回滚账号状态
    const { purgeUserStorageObjectsObserved } = await import("@/lib/storage/purge");
    await purgeUserStorageObjectsObserved(userId);
  }
  return result;
}

/**
 * 守卫化角色更新（事务内完成，P2-3 TOCTOU 修复）。
 *
 * 目标为最后一个有效 admin 时拒绝降权；锁序与 `deleteUserGuarded` 一致
 * （目标行 → admin 集），避免死锁。
 *
 * @param userId - 用户 ID
 * @param role - 新角色（角色目录白名单校验由调用方保证，非法 → 400 在写之前）
 * @returns NOT_FOUND / LAST_ADMIN 或成功
 */
export async function updateUserRoleGuarded(
  userId: string,
  role: string,
): Promise<GuardedWriteResult> {
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, userId);
    if (!target) return { ok: false, code: "NOT_FOUND" };
    if (role !== "admin" && !(await assertNotLastAdmin(tx, target))) {
      return { ok: false, code: "LAST_ADMIN" };
    }
    await writeRoleTx(tx, userId, role);
    return { ok: true };
  });
}

/** 启用/禁用结果（OCR-M1：区分 DELETED 终态与 LAST_ADMIN 拒绝） */
export type SetUserBannedResult =
  | { ok: true }
  | { ok: false; code: "NOT_FOUND" | "DELETED" | "LAST_ADMIN" };

/**
 * 事务化启用/禁用（P2-2：banned 更新与禁用即时吊销原子化）。
 *
 * 禁用路径在同一事务内完成「标记 banned + 吊销 API Key + 删除会话」，部分失败
 * 自动回滚；DELETED 终态（banReason='deleted'）不可变（墓碑保护，OCR-M1）；禁用
 * 最后一个有效 admin 拒绝（LAST_ADMIN，与降权/删除同规则，防平台锁定）。
 *
 * @param userId - 用户 ID
 * @param disabled - 是否禁用
 * @param reason - 禁用原因
 * @param banExpiresIn - 封禁时长（秒，契约上限 365 天）；缺省 ⇒ 永久封禁
 * @returns 结果（ok=false 携带具体拒绝码）
 */
export async function setUserBannedTx(
  userId: string,
  disabled: boolean,
  reason?: string,
  banExpiresIn?: number,
): Promise<SetUserBannedResult> {
  const result = await db.transaction(async (tx): Promise<SetUserBannedResult> => {
    const target = await lockTarget(tx, userId);
    if (!target) return { ok: false, code: "NOT_FOUND" };
    if (target.banReason === DELETED_BAN_REASON) return { ok: false, code: "DELETED" };
    if (disabled && !(await assertNotLastAdmin(tx, target))) {
      return { ok: false, code: "LAST_ADMIN" };
    }
    await writeBannedTx(tx, userId, disabled, reason, banExpiresIn);
    return { ok: true };
  });
  if (result.ok) {
    const { clearAccountBlockedCache } = await import("@/data/account-status");
    clearAccountBlockedCache(userId);
  }
  return result;
}

// ─── A-17 / A-18 / A-37：管理员重置密码专用事务 ───

/** 管理员重置密码入参 */
export interface AdminResetPasswordInput {
  /** 目标用户 ID */
  targetUserId: string;
  /** 操作者（管理员）会话投影——SELF 保护与审计 operator 单一来源 */
  operator: { id: string; name?: string | null };
  /** better-auth 官方哈希产物（`context.password.hash`）；明文口令不进入本层 */
  passwordHash: string;
  /** 请求 IP（审计取证） */
  ip?: string | null;
  /** 邮件投递能力（契约 3 `emailDeliveryReady`）；false 跳过通知，重置仍生效 */
  emailDeliveryReady?: boolean;
}

/** 重置密码结果（SELF / DELETED / LAST_ADMIN 在事务内判定，拒绝即整事务零变更） */
export type AdminResetPasswordResult =
  | {
      ok: true;
      userId: string;
      /** 通知收件人（目标邮箱；null=无邮箱或入队失败，需管理员线下交付一次性密码） */
      notifiedEmail: string | null;
      /** 通知入队是否成功 */
      notified: boolean;
    }
  | { ok: false; code: "NOT_FOUND" | "SELF" | "DELETED" | "LAST_ADMIN" };

/**
 * 管理员重置用户密码（A-17 专用写路径 / A-18 显式审计 / A-37 首登强制改密）。
 *
 * @remarks
 * 事务内顺序：目标行 FOR UPDATE → SELF / 墓碑 / LAST_ADMIN 判定 → 官方哈希写
 * credential 行 → 置 `mustChangePassword` → 吊销会话与 API Key。任一判定拒绝即
 * 提前返回，整事务零写入。
 *
 * LAST_ADMIN 在本路径的语义：最后一个有效 admin 的口令只能由本人经自助找回修改，
 * 他人重置等同接管平台唯一超管账号 → 拒绝（SELF 保护与降权/禁用同口径）。
 *
 * 审计与通知在**提交后**执行：通知失败不得回滚已生效的口令轮换（issue #77 口径），
 * 但通过 `notified:false` 上送 UI。审计写入失败经 `observeAuditWriteFailure` 计数。
 *
 * @param input - 目标、操作者、官方哈希、IP、邮件能力
 * @returns 成功携带通知结果；失败携带拒绝码
 */
export async function adminResetPassword(
  input: AdminResetPasswordInput,
): Promise<AdminResetPasswordResult> {
  if (input.operator.id === input.targetUserId) return { ok: false, code: "SELF" };

  const written = await db.transaction(async (tx): Promise<AdminResetOutcome> => {
    const target = await lockTarget(tx, input.targetUserId);
    if (!target) return { status: "NOT_FOUND" };
    if (target.banReason === DELETED_BAN_REASON) return { status: "REJECTED", code: "DELETED" };
    if (!(await assertNotLastAdmin(tx, target))) return { status: "REJECTED", code: "LAST_ADMIN" };
    await writeCredentialTx(tx, input.targetUserId, input.passwordHash);
    await tx
      .update(users)
      .set({ mustChangePassword: true, updatedAt: new Date() })
      .where(eq(users.id, input.targetUserId));
    await revokeUserCredentials(input.targetUserId, tx);
    return { status: "APPLIED", target };
  });

  if (written.status === "NOT_FOUND") return { ok: false, code: "NOT_FOUND" };
  if (written.status === "REJECTED") return { ok: false, code: written.code };

  const { target } = written;
  // A-18：管理员重置的审计由本函数显式写入（audit-hooks 只覆盖 operator==target
  // 的自助改密；W1 已确认三路径互斥、不双写）
  await recordAdminAudit(
    AUDIT_OPERATION.USER_RESET_PASSWORD,
    input,
    "管理员重置密码（一次性密码，首登需改密）",
  );

  const recipient = target.email;
  if (!recipient || input.emailDeliveryReady === false) {
    return { ok: true, userId: input.targetUserId, notifiedEmail: null, notified: false };
  }
  try {
    await insertAuthEmailEvent(db, {
      source: "better_auth",
      scenario: "password_changed",
      recipient,
      ...(target.locale ? { locale: target.locale } : {}),
      variables: { timestamp: new Date().toISOString() },
    });
    return { ok: true, userId: input.targetUserId, notifiedEmail: recipient, notified: true };
  } catch {
    // 通知入队失败：口令轮换已生效，不回滚（UI 需把一次性密码交付给用户）
    return { ok: true, userId: input.targetUserId, notifiedEmail: null, notified: false };
  }
}

/** `adminResetPassword` 事务回调的内部结局（拒绝/未命中/已写入） */
type AdminResetOutcome =
  | { status: "NOT_FOUND" }
  | { status: "REJECTED"; code: "DELETED" | "LAST_ADMIN" }
  | { status: "APPLIED"; target: LockedTarget };

/**
 * 首登强制改密标记写入（A-37）。
 *
 * @remarks
 * 置位由 `adminResetPassword` / `createUserByAdminTx` 在事务内完成；**清除**由用户
 * 自助改密成功路径调用（W1 `audit-hooks` 的 `account.update.before` 只覆盖
 * operator==target 的自助改密），登录守卫据此拦截（W1/W2 消费）。
 *
 * @param userId - 用户 ID
 * @param value - 目标标记值
 * @returns 是否写入库（目标不存在返回 false）
 */
export async function setMustChangePassword(userId: string, value: boolean): Promise<boolean> {
  const [row] = await db
    .update(users)
    .set({ mustChangePassword: value, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning({ id: users.id });
  return row !== undefined;
}
