/**
 * 用户管理批量写（A-23 全或无事务）：逐条复用与单条路径同一套守卫原语。
 *
 * 自 users-admin.ts 拆分（≤500 行门）；共用事务原语在 users-admin.ts（@internal）。
 */
import { inArray } from "drizzle-orm";

import { db } from "@/db";
import { users } from "@/db/schema/users";

import {
  DELETED_BAN_REASON,
  type BatchIntent,
  losesActiveAdmin,
  lockActiveAdminIds,
  lockedTargetColumns,
  writeBannedTx,
  writeDeleteTx,
  writeRoleTx,
} from "./users-admin";

/** 批量写拒绝码（任一目标命中 → 整事务回滚，零变更） */
export type BatchWriteCode = "EMPTY" | "NOT_FOUND" | "LAST_ADMIN" | "DELETED";

/** 批量写结果 */
export type BatchWriteResult =
  | { ok: true; affected: number }
  | { ok: false; code: BatchWriteCode; targetId?: string | undefined };

/** 批量事务结局 */
type BatchOutcome =
  | { status: "REJECTED"; code: BatchWriteCode; targetId?: string | undefined }
  | { status: "APPLIED"; count: number };

/** 去重+升序（重复 ID 会把 admin 计数算两次；升序与单条锁序一致防死锁） */
function normalizeBatchIds(ids: string[]): string[] {
  return [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))].toSorted();
}

/**
 * 批量写内核（A-23 全或无）：单事务锁定全部目标行（ID 升序 FOR UPDATE）→ 存在性
 * / 墓碑 / LAST_ADMIN 三项判定 → 逐条复用与单条路径同一组写原语。任一判定失败
 * 直接返回拒绝码，事务不写入任何行。
 *
 * @param ids - 目标 ID 列表（≤50 由契约校验；本层去重排序）
 * @param intent - 操作意图
 */
async function batchWriteTx(ids: string[], intent: BatchIntent): Promise<BatchWriteResult> {
  const targets = normalizeBatchIds(ids);
  if (targets.length === 0) return { ok: false, code: "EMPTY" };
  const outcome = await db.transaction(async (tx): Promise<BatchOutcome> => {
    const rows = await tx
      .select(lockedTargetColumns)
      .from(users)
      .where(inArray(users.id, targets))
      .orderBy(users.id)
      .for("update");
    if (rows.length !== targets.length) {
      const found = new Set(rows.map((row) => row.id));
      return {
        status: "REJECTED",
        code: "NOT_FOUND",
        targetId: targets.find((id) => !found.has(id)),
      };
    }
    // 墓碑目标：启用/禁用拒绝（DELETED 不可变，OCR-M1）；重复软删允许（与单条同语义）
    const tombstone =
      intent.kind === "ban" ? rows.find((row) => row.banReason === DELETED_BAN_REASON) : undefined;
    if (tombstone) return { status: "REJECTED", code: "DELETED", targetId: tombstone.id };
    // 批量 LAST_ADMIN：本批将失去的有效 admin 数必须小于现有有效 admin 数
    const losing = rows.filter((row) => losesActiveAdmin(row, intent)).length;
    if (losing > 0) {
      const admins = await lockActiveAdminIds(tx);
      if (admins.length - losing < 1) return { status: "REJECTED", code: "LAST_ADMIN" };
    }
    for (const row of rows) {
      if (intent.kind === "role") await writeRoleTx(tx, row.id, intent.role);
      else if (intent.kind === "delete") await writeDeleteTx(tx, row.id);
      else await writeBannedTx(tx, row.id, intent.disabled, intent.reason);
    }
    return { status: "APPLIED", count: rows.length };
  });
  if (outcome.status === "REJECTED")
    return { ok: false, code: outcome.code, targetId: outcome.targetId };
  return { ok: true, affected: outcome.count };
}

/**
 * 批量改角色（全或无）。角色目录白名单由调用方（procedure）在任何写之前校验，
 * 非法角色 → 400 且零变更；本层负责存在性与 LAST_ADMIN 聚合判定。
 *
 * @param ids - 用户 ID 列表
 * @param role - 目标角色（目录内名称）
 */
export async function batchUpdateUserRolesTx(
  ids: string[],
  role: string,
): Promise<BatchWriteResult> {
  return batchWriteTx(ids, { kind: "role", role });
}

/**
 * 批量启用/禁用（全或无；禁用逐条同事务吊销凭证，与单条 `setUserBannedTx` 同
 * 不变量；批内含墓碑目标 → DELETED 零变更）。
 *
 * @param ids - 用户 ID 列表
 * @param disabled - 是否禁用
 * @param reason - 禁用原因
 */
export async function batchSetUsersBannedTx(
  ids: string[],
  disabled: boolean,
  reason?: string,
): Promise<BatchWriteResult> {
  return batchWriteTx(ids, { kind: "ban", disabled, reason });
}

/**
 * 批量软删除（全或无；墓碑目标允许重复软删，与单条 `deleteUserGuarded` 同语义）。
 *
 * @param ids - 用户 ID 列表
 */
export async function batchDeleteUsersTx(ids: string[]): Promise<BatchWriteResult> {
  const result = await batchWriteTx(ids, { kind: "delete" });
  if (result.ok) {
    // 与单条软删同语义：提交后清理本地对象（失败只告警）
    const { purgeUserStorageObjectsObserved } = await import("@/lib/storage/purge");
    for (const userId of new Set(ids)) {
      await purgeUserStorageObjectsObserved(userId);
    }
  }
  return result;
}
