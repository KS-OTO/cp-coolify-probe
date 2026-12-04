import { eq } from "drizzle-orm";

/**
 * `user_admin_index` 触发器与删号级联（真实 DB，事务内回滚）。
 *
 * 覆盖 QA 阻断项：投影增删两侧、心跳不触达、删号不重建、设备 SET NULL、
 * 策略/规则文件/通知 CASCADE、反馈 SET NULL。
 */
import { describe, expect, it } from "bun:test";

import { generateId } from "@better-auth/core/utils/id";

import { db } from "@/db";
import { appFeedback } from "@/db/schema/app-feedback";
import { appNotifications } from "@/db/schema/app-notifications";
import { devices } from "@/db/schema/devices";
import { ruleFiles } from "@/db/schema/internal/rule-files";
import { ruleSets } from "@/db/schema/policies";
import { userAdminIndex } from "@/db/schema/user-admin-index";
import { users } from "@/db/schema/users";

describe("user_admin_index 触发器（真实 DB）", () => {
  it("设备/策略/规则文件/通知/反馈写入与删号级联", async () => {
    const rollback = new Error("rollback");
    await expect(
      db.transaction(async (tx) => {
        const userId = generateId();
        const deviceId = `dev_${userId}`;
        const policyId = `pp_${userId}`;
        await tx.insert(users).values({ id: userId, name: "投影测试" });
        await tx.insert(devices).values({
          deviceId,
          accountId: userId,
          name: "test",
          platform: "android",
          role: "master",
          status: "active",
        });
        let [projection] = await tx.select().from(userAdminIndex).where(eq(userAdminIndex.userId, userId));
        expect(projection?.hasApp).toBe(true);
        expect(projection?.activeDevices).toBe(1);
        expect(projection?.totalDevices).toBe(1);

        // 心跳更新不触达投影（updated_at 不变）
        const before = projection?.updatedAt;
        await tx.update(devices).set({ lastHeartbeatAt: new Date() }).where(eq(devices.deviceId, deviceId));
        [projection] = await tx.select().from(userAdminIndex).where(eq(userAdminIndex.userId, userId));
        expect(projection?.updatedAt).toEqual(before);

        await tx.update(devices).set({ status: "removed" }).where(eq(devices.deviceId, deviceId));
        [projection] = await tx.select().from(userAdminIndex).where(eq(userAdminIndex.userId, userId));
        expect(projection?.activeDevices).toBe(0);
        expect(projection?.hasApp).toBe(true);

        await tx.insert(ruleSets).values({ policyId, accountId: userId, name: "p" });
        await tx.insert(ruleFiles).values({
          id: generateId(),
          userId,
          name: "f.jsonl",
          objectKey: `rule-data/${userId}/f.jsonl`,
          sizeBytes: 1,
          lineCount: 1,
          sha256: "a".repeat(64),
        });
        await tx.insert(appNotifications).values({
          id: `ntf_${userId}`,
          accountId: userId,
          kind: "policy",
          titleKey: "t",
          bodyKey: "b",
          expiresAt: new Date(Date.now() + 86_400_000),
        });
        await tx.insert(appFeedback).values({
          id: `fb_${userId}`,
          deviceId,
          accountId: userId,
          clientFeedbackId: generateId(),
          category: "bug",
          content: "x",
          appVersion: "1.0.0",
          os: "android",
          locale: "zh-CN",
        });
        [projection] = await tx.select().from(userAdminIndex).where(eq(userAdminIndex.userId, userId));
        expect(projection?.policyId).toBe(policyId);

        await tx.delete(users).where(eq(users.id, userId));
        expect(await tx.select().from(userAdminIndex).where(eq(userAdminIndex.userId, userId))).toHaveLength(0);
        expect(await tx.select().from(ruleSets).where(eq(ruleSets.policyId, policyId))).toHaveLength(0);
        expect(await tx.select().from(ruleFiles).where(eq(ruleFiles.userId, userId))).toHaveLength(0);
        expect(await tx.select().from(appNotifications).where(eq(appNotifications.accountId, userId))).toHaveLength(0);
        const [device] = await tx.select().from(devices).where(eq(devices.deviceId, deviceId));
        expect(device?.accountId).toBeNull();
        const [feedback] = await tx
          .select()
          .from(appFeedback)
          .where(eq(appFeedback.id, `fb_${userId}`));
        expect(feedback?.accountId).toBeNull();
        throw rollback;
      }),
    ).rejects.toThrow("rollback");
  });
});
