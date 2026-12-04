/**
 * 计费数据层单测：订阅幂等写、支付事件重放、权益投影重算与缺失回退。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const selectLimit = mock(async () => [] as unknown[]);
const orderBy = mock(() => ({ limit: selectLimit }));
const selectWhere = mock(() => ({ limit: selectLimit, orderBy }));
const selectFrom = mock(() => ({ where: selectWhere }));
const select = mock(() => ({ from: selectFrom }));

const updateWhere = mock(async () => undefined);
const updateSet = mock(() => ({ where: updateWhere }));
const update = mock(() => ({ set: updateSet }));

const insertReturning = mock(async () => [] as { id: string }[]);
const insertOnConflictDoNothing = mock(() => ({ returning: insertReturning }));
const insertOnConflictDoUpdate = mock(async () => undefined);
const insertValues = mock(() => ({
  onConflictDoNothing: insertOnConflictDoNothing,
  onConflictDoUpdate: insertOnConflictDoUpdate,
}));
const insert = mock(() => ({ values: insertValues }));
const execute = mock(async () => [] as unknown[]);

mock.module("@/db", () => ({ db: { select, update, insert, execute } }));

const { getEntitlementTier, projectEntitlement, recordPaymentEvent, resolveEntitlementTier, upsertSubscription } =
  await import("./billing");
const {
  cancelActiveSubscriptions,
  claimSubscriptionCancelJob,
  enqueueSubscriptionCancel,
  finishSubscriptionCancelJob,
  requeueStaleSubscriptionCancelJobs,
} = await import("./billing-cancel");

const periodStart = new Date("2026-01-01T00:00:00Z");
const periodEnd = new Date("2026-02-01T00:00:00Z");

beforeEach(() => {
  for (const fn of [
    select,
    selectWhere,
    selectFrom,
    update,
    updateSet,
    updateWhere,
    insert,
    insertValues,
    insertOnConflictDoNothing,
    insertOnConflictDoUpdate,
    execute,
  ]) {
    fn.mockClear();
  }
  selectLimit.mockReset();
  selectLimit.mockResolvedValue([]);
  insertReturning.mockReset();
  insertReturning.mockResolvedValue([]);
  execute.mockReset();
  execute.mockResolvedValue([]);
});

describe("upsertSubscription", () => {
  it("既有订阅 → update 并返回 created=false", async () => {
    selectLimit.mockResolvedValueOnce([{ id: "sub_existing" }]);
    const result = await upsertSubscription({
      userId: "u1",
      tier: "plus",
      status: "active",
      periodStart,
      periodEnd,
      provider: "stripe",
      providerSubscriptionId: "sub_123",
    });
    expect(result).toEqual({ id: "sub_existing", created: false });
    expect(updateSet).toHaveBeenCalledTimes(1);
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("新订阅 → insert 并返回 created=true", async () => {
    const result = await upsertSubscription({
      userId: "u1",
      tier: "pro",
      status: "active",
      periodStart,
      periodEnd,
      provider: "stripe",
      providerSubscriptionId: "sub_new",
      cancelAtPeriodEnd: true,
    });
    expect(result.created).toBe(true);
    expect(result.id).toStartWith("sub_");
    expect(insertValues).toHaveBeenCalledTimes(1);
  });
});

describe("recordPaymentEvent", () => {
  it("首次事件 → replayed=false", async () => {
    insertReturning.mockResolvedValueOnce([{ id: "paymentEvent_1" }]);
    const result = await recordPaymentEvent({
      provider: "stripe",
      providerEventId: "evt_1",
      type: "invoice.paid",
      occurredAt: new Date(),
    });
    expect(result).toEqual({ id: "paymentEvent_1", replayed: false });
  });

  it("重复事件 → 返回既有行 replayed=true", async () => {
    selectLimit.mockResolvedValueOnce([{ id: "paymentEvent_existing" }]);
    const result = await recordPaymentEvent({
      userId: "u1",
      provider: "stripe",
      providerEventId: "evt_1",
      type: "invoice.paid",
      occurredAt: new Date(),
    });
    expect(result).toEqual({ id: "paymentEvent_existing", replayed: true });
  });
});

describe("projectEntitlement / getEntitlementTier", () => {
  it("active/past_due 订阅 → 投影档位并 upsert", async () => {
    selectLimit.mockResolvedValueOnce([{ tier: "pro", periodEnd }]);
    await expect(projectEntitlement("u1")).resolves.toBe("pro");
    expect(insertOnConflictDoUpdate).toHaveBeenCalledTimes(1);
  });

  it("无有效订阅 → free + default 来源", async () => {
    await expect(projectEntitlement("u1")).resolves.toBe("free");
    expect(insertOnConflictDoUpdate).toHaveBeenCalledTimes(1);
  });

  it("读投影：有行取档位，无行回退 free", async () => {
    selectLimit.mockResolvedValueOnce([{ tier: "plus" }]);
    await expect(getEntitlementTier("u1")).resolves.toBe("plus");
    selectLimit.mockResolvedValueOnce([]);
    await expect(getEntitlementTier("u2")).resolves.toBe("free");
  });

  it("投影过期 → free；resolveEntitlementTier 读同一投影", async () => {
    selectLimit.mockResolvedValueOnce([{ tier: "pro", validUntil: new Date(Date.now() - 1_000) }]);
    await expect(getEntitlementTier("u1")).resolves.toBe("free");
    selectLimit.mockResolvedValueOnce([{ tier: "pro", validUntil: new Date(Date.now() + 60_000) }]);
    await expect(resolveEntitlementTier("u1")).resolves.toBe("pro");
  });
});

describe("subscription cancel outbox", () => {
  it("enqueue 幂等写入 + 取消 active 订阅并入队", async () => {
    await enqueueSubscriptionCancel({
      subscriptionId: "sub_1",
      provider: "stripe",
      providerSubscriptionId: "provider_1",
    });
    expect(insertValues).toHaveBeenCalledTimes(1);

    selectLimit.mockResolvedValueOnce([{ id: "sub_1", provider: "stripe", providerSubscriptionId: "provider_1" }]);
    await cancelActiveSubscriptions("u1");
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "canceled", cancelAtPeriodEnd: true }));
    expect(insertValues).toHaveBeenCalledTimes(2);

    insertValues.mockClear();
    selectLimit.mockResolvedValueOnce([]);
    await cancelActiveSubscriptions("u2");
    expect(insertValues).not.toHaveBeenCalled();
  });

  it("claim 认领任务；finish 成功/重试/人工/失败", async () => {
    execute.mockResolvedValueOnce([{ id: "job_1", provider: "stripe", providerSubscriptionId: "sub_1", attempts: 1 }]);
    const job = await claimSubscriptionCancelJob("worker-1");
    expect(job).toEqual({
      id: "job_1",
      provider: "stripe",
      providerSubscriptionId: "sub_1",
      attempts: 1,
    });

    await finishSubscriptionCancelJob(job!, { status: "succeeded" });
    expect(updateSet).toHaveBeenLastCalledWith(expect.objectContaining({ status: "succeeded", lastError: null }));

    await finishSubscriptionCancelJob(job!, { status: "retry", error: "503" });
    expect(updateSet).toHaveBeenLastCalledWith(expect.objectContaining({ status: "pending", lastError: "503" }));

    await finishSubscriptionCancelJob(job!, { status: "manual_review", reason: "store" });
    expect(updateSet).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: "manual_review", lastError: "store" }),
    );

    await finishSubscriptionCancelJob({ ...job!, attempts: 8 }, { status: "retry", error: "x" });
    expect(updateSet).toHaveBeenLastCalledWith(expect.objectContaining({ status: "failed" }));
  });

  it("回收僵死 processing 任务", async () => {
    await requeueStaleSubscriptionCancelJobs(new Date(Date.now() - 60_000));
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "pending" }));
  });
});
