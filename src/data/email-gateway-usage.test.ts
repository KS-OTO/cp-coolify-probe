/**
 * 邮件网关每日额度 DAL 测试：预留、上限、过期保守记账、确认与释放。
 *
 * @remarks 通过 mock `db.execute` 的返回序列模拟事务内 SQL 结果，
 * 仅断言对外行为与关键 SQL 调用次数。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const execute = mock();
const transaction = mock(async (callback: (tx: { execute: typeof execute }) => unknown) => callback({ execute }));
mock.module("@/db", () => ({ db: { execute, transaction } }));
mock.module("nanoid", () => ({ nanoid: () => "reservation-1" }));

const { RESERVATION_TTL_MS, confirmGatewayQuota, getGatewaySentCount, releaseGatewayQuota, reserveGatewayQuota } =
  await import("./email-gateway-usage");

const input = {
  gatewayId: "default",
  providerId: "p1",
  usageDate: "2026-12-03",
  dailyLimit: 300,
};

beforeEach(() => {
  execute.mockReset();
  execute.mockResolvedValue([]);
});

describe("reserveGatewayQuota", () => {
  it("未达上限时写入预留并返回 ID", async () => {
    execute
      .mockResolvedValueOnce([]) // INSERT usage
      .mockResolvedValueOnce([{ sentCount: 2 }])
      .mockResolvedValueOnce([]) // 过期预留
      .mockResolvedValueOnce([{ count: 3 }])
      .mockResolvedValueOnce([]); // INSERT reservation
    expect(await reserveGatewayQuota(input)).toBe("reservation-1");
    expect(execute).toHaveBeenCalledTimes(5);
  });

  it("已成功数达到上限时返回 null", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ sentCount: 300 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ count: 0 }]);
    expect(await reserveGatewayQuota(input)).toBeNull();
    expect(execute).toHaveBeenCalledTimes(4);
  });

  it("过期预留按已发送保守记账并阻止超额", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ sentCount: 1 }])
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }])
      .mockResolvedValueOnce([]) // UPDATE sent_count
      .mockResolvedValueOnce([{ count: 0 }]);
    expect(await reserveGatewayQuota({ ...input, dailyLimit: 3 })).toBeNull();
    expect(execute).toHaveBeenCalledTimes(5);
  });

  it("在途预留计入上限", async () => {
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ sentCount: 5 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ count: 5 }]);
    expect(await reserveGatewayQuota({ ...input, dailyLimit: 10 })).toBeNull();
  });

  it("自定义 TTL 与默认 TTL 均可用", async () => {
    expect(RESERVATION_TTL_MS).toBe(300_000);
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ sentCount: 0 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ count: 0 }])
      .mockResolvedValueOnce([]);
    expect(await reserveGatewayQuota({ ...input, ttlMs: 1000 })).toBe("reservation-1");
  });
});

describe("confirm / release / sent count", () => {
  it("确认成功执行 CTE 更新", async () => {
    await confirmGatewayQuota("r1");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("释放预留执行删除", async () => {
    await releaseGatewayQuota("r1");
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("读取成功数；无行返回 0", async () => {
    execute.mockResolvedValueOnce([{ sentCount: 8 }]);
    expect(await getGatewaySentCount(input)).toBe(8);
    execute.mockResolvedValueOnce([]);
    expect(await getGatewaySentCount(input)).toBe(0);
  });
});
