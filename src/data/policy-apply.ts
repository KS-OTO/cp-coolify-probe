/**
 * 策略应用回执 DAL（`policy_apply_records`，P2-07 / APP API-69）。
 *
 * 语义（`api_req/03_防护方案与策略对象.md:838`）：
 * - 幂等键 `deviceId + policyId + policyRevision`，保留 7 天；
 * - 后到结果**覆盖**前值，`replayed=true`，不重复计数；
 * - 只记录结果，不改策略对象、不递增任何 revision。
 */
import "server-only";
import { and, eq } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { policyApplyRecords, type PolicyApplyResult } from "@/db/schema/policy-apply";
import { prefixedId } from "@/lib/contract/id";

/** 上报入参（已通过处理器校验） */
export interface ApplyReportInput {
  /** 上报设备 */
  deviceId: string;
  /** 所属方案 */
  policyId: string;
  /** 归属账号 */
  accountId: string;
  /** 端侧应用的策略版本 */
  revision: number;
  /** 端侧应用的 `ETag` */
  etag: string;
  /** 四态结果 */
  result: PolicyApplyResult;
  /** 失败原因码（`applied` 时为空） */
  errorCode: string | null;
  /** 端侧应用时刻 */
  appliedAt: Date;
  /** 端侧耗时（毫秒） */
  durationMs: number;
  /** 端侧冲突计数 */
  conflictCount: number;
  /** 服务端当前时刻 */
  now: Date;
  /** 事务客户端（幂等场景与业务写入同提交） */
  client?: DbClient;
}

/** 写入结果 */
export interface ApplyReportWriteResult {
  /** 是否覆盖既有回执（同设备同版本二次上报） */
  replayed: boolean;
  /** 回执主键 */
  id: string;
}

/**
 * 写入/覆盖应用回执。
 *
 * @param input - 上报数据
 * @returns 是否覆盖 + 回执主键
 */
export async function upsertApplyReport(input: ApplyReportInput): Promise<ApplyReportWriteResult> {
  const db = resolveClient(input.client);

  const existing = await db
    .select({ id: policyApplyRecords.id })
    .from(policyApplyRecords)
    .where(
      and(
        eq(policyApplyRecords.deviceId, input.deviceId),
        eq(policyApplyRecords.policyId, input.policyId),
        eq(policyApplyRecords.revision, input.revision),
      ),
    )
    .limit(1);

  const previous = existing[0];
  const values = {
    etag: input.etag,
    result: input.result,
    errorCode: input.errorCode,
    appliedAt: input.appliedAt,
    durationMs: input.durationMs,
    conflictCount: input.conflictCount,
    updatedAt: input.now,
  };

  if (previous) {
    await db.update(policyApplyRecords).set(values).where(eq(policyApplyRecords.id, previous.id));
    return { replayed: true, id: previous.id };
  }

  const id = prefixedId("applyReport", input.now.getTime());
  await db.insert(policyApplyRecords).values({
    id,
    deviceId: input.deviceId,
    policyId: input.policyId,
    revision: input.revision,
    createdAt: input.now,
    ...values,
  });
  return { replayed: false, id };
}
