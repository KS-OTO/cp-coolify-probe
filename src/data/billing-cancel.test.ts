/**
 * 订阅取消 outbox 入队/幂等单测（完整 worker 状态机见 billing.test.ts）。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const insertValues = mock(() => ({ onConflictDoNothing: mock(async () => undefined) }));
const insert = mock(() => ({ values: insertValues }));
const selectLimit = mock(async () => [] as unknown[]);
const selectWhere = mock(() => ({ limit: selectLimit }));
const selectFrom = mock(() => ({ where: selectWhere }));
const select = mock(() => ({ from: selectFrom }));
const updateWhere = mock(async () => undefined);
const updateSet = mock(() => ({ where: updateWhere }));
const update = mock(() => ({ set: updateSet }));
const execute = mock(async () => [] as unknown[]);

mock.module("@/db", () => ({ db: { insert, select, update, execute } }));

const { cancelActiveSubscriptions, enqueueSubscriptionCancel } = await import("./billing-cancel");

beforeEach(() => {
  for (const fn of [
    insert,
    insertValues,
    select,
    selectFrom,
    selectWhere,
    selectLimit,
    update,
    updateSet,
    updateWhere,
    execute,
  ]) {
    fn.mockClear();
  }
  selectLimit.mockResolvedValue([]);
  execute.mockResolvedValue([]);
});

describe("enqueueSubscriptionCancel", () => {
  it("写入 pending 任务且冲突忽略", async () => {
    await enqueueSubscriptionCancel({
      subscriptionId: "sub_1",
      provider: "stripe",
      providerSubscriptionId: "provider_1",
    });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        subscriptionId: "sub_1",
        provider: "stripe",
        status: "pending",
      }),
    );
  });

  it("无 active 订阅时不更新/不入队", async () => {
    await cancelActiveSubscriptions("u1");
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });
});
