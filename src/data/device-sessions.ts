/**
 * 设备会话 drizzle 适配（`DeviceSessionStore` 生产实现，P1-04）。
 *
 * 只存 `token_hash`（sha256 hex），明文令牌永不入库；吊销即时生效
 * （`revoked_at` 非空即失效），无需 `jti` 黑名单。
 */
import "server-only";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { deviceSessions } from "@/db/schema/devices";
import type { DeviceSessionRecord, DeviceSessionStore } from "@/server/auth/device-token";

/**
 * 构造生产会话存储（单例由设备域 runtime 持有）。
 *
 * @returns `DeviceSessionStore` 的 drizzle 实现
 */
export function createDrizzleDeviceSessionStore(): DeviceSessionStore {
  return {
    async findByTokenHash(tokenHash) {
      const rows = await db
        .select()
        .from(deviceSessions)
        .where(eq(deviceSessions.tokenHash, tokenHash))
        .limit(1);
      const row = rows[0];
      if (row === undefined) return null;
      const record: DeviceSessionRecord = {
        tokenHash: row.tokenHash,
        deviceId: row.deviceId,
        accountId: row.accountId,
        consentEpoch: row.consentEpoch,
        slidingExpiresAt: row.slidingExpiresAt,
        lastSeenAt: row.lastSeenAt,
        revokedAt: row.revokedAt,
        revokedReason: row.revokedReason,
      };
      return record;
    },

    async insert(record) {
      await db.insert(deviceSessions).values({
        tokenHash: record.tokenHash,
        deviceId: record.deviceId,
        accountId: record.accountId,
        consentEpoch: record.consentEpoch,
        slidingExpiresAt: record.slidingExpiresAt,
        lastSeenAt: record.lastSeenAt,
        revokedAt: record.revokedAt,
        revokedReason: record.revokedReason,
      });
    },

    async touch(tokenHash, at) {
      await db
        .update(deviceSessions)
        .set({ lastSeenAt: at })
        .where(eq(deviceSessions.tokenHash, tokenHash));
    },

    async revoke(tokenHash, reason, at) {
      await db
        .update(deviceSessions)
        .set({ revokedAt: at, revokedReason: reason })
        .where(and(eq(deviceSessions.tokenHash, tokenHash), isNull(deviceSessions.revokedAt)));
    },

    async setConsentEpoch(tokenHash, epoch) {
      await db
        .update(deviceSessions)
        .set({ consentEpoch: epoch })
        .where(eq(deviceSessions.tokenHash, tokenHash));
    },

    async revokeAll(deviceId, reason, at) {
      const rows = await db
        .update(deviceSessions)
        .set({ revokedAt: at, revokedReason: reason })
        .where(and(eq(deviceSessions.deviceId, deviceId), isNull(deviceSessions.revokedAt)))
        .returning({ tokenHash: deviceSessions.tokenHash });
      return rows.length === 0 ? null : at;
    },
  };
}
