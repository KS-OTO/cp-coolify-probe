import { eq } from "drizzle-orm";

/**
 * 订阅取消 outbox 真实 DB 冒烟：入队 → SKIP LOCKED 认领 → 完成。
 */
import { describe, expect, it } from "bun:test";

import { generateId } from "@better-auth/core/utils/id";

import { upsertSubscription } from "@/data/billing";
import {
  claimSubscriptionCancelJob,
  enqueueSubscriptionCancel,
  finishSubscriptionCancelJob,
} from "@/data/billing-cancel";
import { db } from "@/db";
import { subscriptionCancelJobs } from "@/db/schema/billing";
import { users } from "@/db/schema/users";

describe("subscription_cancel_job", () => {
  it("入队后可被认领并标记成功", async () => {
    const userId = generateId();
    const providerSubscriptionId = `sub_test_${userId}`;
    try {
      await db.insert(users).values({ id: userId, name: "Billing" });
      const subscription = await upsertSubscription({
        userId,
        tier: "plus",
        status: "active",
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 86_400_000),
        provider: "stripe",
        providerSubscriptionId,
      });
      await enqueueSubscriptionCancel({
        subscriptionId: subscription.id,
        provider: "stripe",
        providerSubscriptionId,
      });

      const job = await claimSubscriptionCancelJob("test-worker");
      expect(job).toMatchObject({ provider: "stripe", providerSubscriptionId });
      await finishSubscriptionCancelJob(job!, { status: "succeeded" });
      const [row] = await db.select().from(subscriptionCancelJobs).where(eq(subscriptionCancelJobs.id, job!.id));
      expect(row?.status).toBe("succeeded");
    } finally {
      await db.delete(users).where(eq(users.id, userId));
    }
  });
});
