/**
 * 管理员重置 2FA 数据层测试：事务内删除绑定/关闭标记/吊销会话。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("./users-admin", () => ({ DELETED_BAN_REASON: "deleted" }));

const transactionMock = mock();
const txSelect = mock();
const txDelete = mock();
const txUpdate = mock();
const txUpdateSet = mock();
const txUpdateWhere = mock();
const txDeleteWhere = mock();
const txObject = { select: txSelect, delete: txDelete, update: txUpdate };

txDelete.mockReturnValue({ where: txDeleteWhere });
txUpdate.mockReturnValue({ set: txUpdateSet });
txUpdateSet.mockReturnValue({ where: txUpdateWhere });

mock.module("@/db", () => ({ db: { transaction: transactionMock } }));

const { resetUserTwoFactor } = await import("./two-factor-admin");

function selectRows(rows: unknown[]) {
  return {
    from: () => ({
      where: () => ({ limit: async () => rows }),
    }),
  };
}

beforeEach(() => {
  transactionMock.mockReset();
  txSelect.mockReset();
  txDelete.mockClear();
  txUpdate.mockClear();
  txUpdateSet.mockClear();
  txUpdateWhere.mockClear();
  txDeleteWhere.mockClear();
  transactionMock.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txObject));
  txDelete.mockReturnValue({ where: txDeleteWhere });
  txUpdate.mockReturnValue({ set: txUpdateSet });
  txUpdateSet.mockReturnValue({ where: txUpdateWhere });
});

describe("resetUserTwoFactor", () => {
  it("成功：删除 twoFactor + sessions，关闭 twoFactorEnabled", async () => {
    txSelect.mockReturnValue(selectRows([{ id: "u1", email: "u@example.com", banReason: null }]));
    const result = await resetUserTwoFactor("u1");
    expect(result).toEqual({ ok: true, email: "u@example.com" });
    expect(txDelete).toHaveBeenCalledTimes(2);
    expect(txUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ twoFactorEnabled: false }));
  });

  it("目标不存在 → NOT_FOUND，不写库", async () => {
    txSelect.mockReturnValue(selectRows([]));
    expect(await resetUserTwoFactor("missing")).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(txDelete).not.toHaveBeenCalled();
  });

  it("已软删用户 → DELETED，不写库", async () => {
    txSelect.mockReturnValue(selectRows([{ id: "u1", email: "u@example.com", banReason: "deleted" }]));
    expect(await resetUserTwoFactor("u1")).toEqual({ ok: false, code: "DELETED" });
    expect(txDelete).not.toHaveBeenCalled();
  });
});
