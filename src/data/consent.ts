/**
 * 统计同意数据访问（`stats_consents`，C-32/C-44；API-75）。
 *
 * 纪律：
 * - **单写入口**：`writeStatsConsent` 是唯一的纪元推进点（同值不变、切换 +1）；
 * - **行锁**：`for update` 保证并发写不产生重复纪元；
 * - **只存状态**：不落端侧指纹、不落 IP、不落原始 `deviceProof`。
 */
import "server-only";
import { and, eq } from "drizzle-orm";

import { db } from "@/db";
import { asEnum } from "@/db/rows";
import { statsConsents } from "@/db/schema/consent";
import { devices } from "@/db/schema/devices";
import { prefixedId } from "@/lib/contract/id";

/** 同意状态（`unset` 表示"无行"，不落库） */
export type ConsentState = "granted" | "revoked";

/** 同意读模型 */
export interface ConsentRecord {
  /** 同意记录标识（`con_` + ULID） */
  consentId: string;
  /** 设备标识 */
  deviceId: string;
  /** 账号归属快照（匿名设备为 null） */
  accountId: string | null;
  /** 当前状态 */
  state: ConsentState;
  /** 当前纪元（≥1） */
  consentEpoch: number;
  /** 最近授予时间 */
  consentedAt: Date;
  /** 最近撤回时间 */
  revokedAt: Date | null;
}

/** 写入入参 */
export interface WriteStatsConsentInput {
  /** 设备标识 */
  deviceId: string;
  /** 账号归属（匿名设备为 null） */
  accountId: string | null;
  /** 目标状态 */
  state: ConsentState;
  /** 端侧上报的政策版本 */
  policyVersion: string;
  /** 同意文本版本 */
  consentVersion: string;
  /** 写入时刻（注入便于测试） */
  now: Date;
}

/**
 * 读取设备同意状态。
 *
 * @param deviceId - 设备标识
 * @returns 同意记录；未同意过返回 null（端侧语义 `unset`）
 */
export async function readStatsConsent(deviceId: string): Promise<ConsentRecord | null> {
  const [row] = await db
    .select()
    .from(statsConsents)
    .where(eq(statsConsents.deviceId, deviceId))
    .limit(1);
  return row === undefined ? null : toRecord(row);
}

/**
 * 写入同意状态（幂等：同状态重复提交不推进纪元）。
 *
 * @param input - 写入入参
 * @returns 写入后的记录与是否发生状态切换
 */
export async function writeStatsConsent(
  input: WriteStatsConsentInput,
): Promise<{ record: ConsentRecord; changed: boolean }> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(statsConsents)
      .where(eq(statsConsents.deviceId, input.deviceId))
      .for("update");

    if (current === undefined) {
      const nextEpoch = 1;
      const [inserted] = await tx
        .insert(statsConsents)
        .values({
          consentId: prefixedId("consent"),
          deviceId: input.deviceId,
          accountId: input.accountId,
          state: input.state,
          consentEpoch: nextEpoch,
          policyVersion: input.policyVersion,
          consentVersion: input.consentVersion,
          consentedAt: input.now,
          revokedAt: input.state === "revoked" ? input.now : null,
          updatedAt: input.now,
        })
        .returning();
      return {
        record: toRecord(requireRow(inserted, "insert")),
        changed: true,
      };
    }

    if (current.state === input.state) {
      // 同值重复：不推进纪元、不改版本快照（保证重放语义稳定）
      return { record: toRecord(current), changed: false };
    }

    const [updated] = await tx
      .update(statsConsents)
      .set({
        accountId: input.accountId ?? current.accountId,
        state: input.state,
        consentEpoch: current.consentEpoch + 1,
        policyVersion: input.policyVersion,
        consentVersion: input.consentVersion,
        consentedAt: input.state === "granted" ? input.now : current.consentedAt,
        revokedAt: input.state === "revoked" ? input.now : null,
        updatedAt: input.now,
      })
      .where(eq(statsConsents.deviceId, input.deviceId))
      .returning();
    return { record: toRecord(requireRow(updated, "update")), changed: true };
  });
}

/**
 * 行 → 读模型。
 *
 * @param row - `stats_consents` 行
 * @returns 读模型
 */
function toRecord(row: typeof statsConsents.$inferSelect): ConsentRecord {
  return {
    consentId: row.consentId,
    deviceId: row.deviceId,
    accountId: row.accountId,
    state: asEnum(row.state, ["granted", "revoked"] as const, "revoked"),
    consentEpoch: row.consentEpoch,
    consentedAt: row.consentedAt,
    revokedAt: row.revokedAt,
  };
}

/**
 * 断言 `returning()` 至少返回一行（PG 正常必满足；不满足即视为存储层异常）。
 *
 * @param row - 返回行
 * @param operation - 操作名（用于错误消息）
 * @returns 非空行
 */
function requireRow(
  row: typeof statsConsents.$inferSelect | undefined,
  operation: string,
): typeof statsConsents.$inferSelect {
  if (row === undefined) throw new Error(`stats_consents ${operation} returned no row`);
  return row;
}

/**
 * 列出账号下已同意统计的设备（账号级聚合的 k 分母与设备集合）。
 *
 * @param accountId - 账号标识
 * @returns 已同意且未移除的设备标识（按 `device_id` 升序，保证可复现）
 */
export async function listConsentedDeviceIds(accountId: string): Promise<string[]> {
  const rows = await db
    .select({ deviceId: statsConsents.deviceId })
    .from(statsConsents)
    .innerJoin(devices, eq(devices.deviceId, statsConsents.deviceId))
    .where(
      and(
        eq(statsConsents.state, "granted"),
        eq(devices.accountId, accountId),
        eq(devices.status, "active"),
      ),
    )
    .orderBy(statsConsents.deviceId);
  return rows.map((row) => row.deviceId);
}
