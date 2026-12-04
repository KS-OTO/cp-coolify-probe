/**
 * A-23 批量写（users-admin-batch）：全或无事务语义。
 *
 * - 空批 → EMPTY（不开事务）
 * - 目标缺失 → NOT_FOUND（带 targetId）
 * - 墓碑目标（批内含 DELETED）→ DELETED
 * - LAST_ADMIN 聚合 → 整批拒绝零变更
 * - 成功 → 逐条复用单条写原语，返回 affected
 *
 * @remarks
 * tx.select 按队列返回行集：第一次=目标行（ID 升序 FOR UPDATE），
 * 第二次=有效 admin 集（仅在 LAST_ADMIN 判定时触发）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

mock.module("@/data/audit-logs", () => ({
  AUDIT_OPERATION: {
    USER_UPDATE: "user.update",
    USER_RESET_PASSWORD: "user.reset-password",
    USER_CHANGE_EMAIL: "user.change-email",
  },
  insertOperationLog: mock(async () => {}),
  observeAuditWriteFailure: mock(() => {}),
}));
const mockPurgeStorage = mock(async () => undefined);
mock.module("@/lib/storage/purge", () => ({
  purgeUserStorageObjectsObserved: mockPurgeStorage,
}));
mock.module("@/data/email", () => ({ insertAuthEmailEvent: mock(async () => ({ id: "evt-1" })) }));
mock.module("@/data/billing", () => ({ cancelActiveSubscriptions: mock(async () => undefined) }));
mock.module("@/lib/email/service", () => ({ sendTemplateEmail: mock(async () => ({ ok: true })) }));
mock.module("@/db/schema/roles", () => ({ roles: { name: "name", id: "id" } }));

import { users } from "@/db/schema/users";

/** 每次 tx.select 从队列取一组行（目标行 → admin 集） */
let selectQueue: unknown[][] = [];

const txSelect = mock(() => {
  const rows = selectQueue.shift() ?? [];
  return {
    from: mock(() => ({
      where: mock(() => ({
        orderBy: mock(() => ({ for: mock(async () => rows) })),
        for: mock(async () => rows),
        limit: mock(async () => []),
      })),
    })),
  };
});

const txUpdateWhere = mock(() => Promise.resolve(undefined));
const txUpdateSet = mock(() => ({ where: txUpdateWhere }));
const txUpdate = mock(() => ({ set: txUpdateSet }));
const txDeleteWhere = mock(() => Promise.resolve(undefined));
const txDelete = mock(() => ({ where: txDeleteWhere }));

const txInsertValues = mock(() => ({ onConflictDoNothing: mock(async () => undefined) }));
const txInsert = mock(() => ({ values: txInsertValues }));

const transactionMock = mock(async (cb: (tx: unknown) => unknown) =>
  cb({ select: txSelect, update: txUpdate, delete: txDelete, insert: txInsert }),
);

mock.module("@/db", () => ({ db: { transaction: transactionMock, update: mock() } }));

/** 目标行投影（batchWriteTx 的 lockedTargetColumns 形状） */
const row = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  role: "normal-user",
  banned: false,
  banReason: null,
  email: `${id}@example.com`,
  locale: null,
  ...overrides,
});

beforeEach(() => {
  selectQueue = [];
  txSelect.mockClear();
  txUpdate.mockClear();
  txUpdateSet.mockClear();
  txUpdateWhere.mockClear();
  txDelete.mockClear();
  txDeleteWhere.mockClear();
  txInsert.mockClear();
  txInsertValues.mockClear();
});

const { batchUpdateUserRolesTx, batchSetUsersBannedTx, batchDeleteUsersTx } = await import("./users-admin-batch");

describe("users-admin-batch（A-23 全或无）", () => {
  it("空批（去重后为空）→ EMPTY，不开事务", async () => {
    const result = await batchUpdateUserRolesTx(["", ""], "normal-user");
    expect(result).toEqual({ ok: false, code: "EMPTY" });
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("目标缺失 → NOT_FOUND 并携带缺失 targetId，零写入", async () => {
    selectQueue = [[row("u1")]];
    const result = await batchUpdateUserRolesTx(["u1", "u2"], "normal-user");
    expect(result).toEqual({ ok: false, code: "NOT_FOUND", targetId: "u2" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("批内含墓碑目标 → DELETED 整批拒绝（启用/禁用）", async () => {
    selectQueue = [[row("u1"), row("u2", { banReason: "deleted", banned: true })]];
    const result = await batchSetUsersBannedTx(["u2", "u1"], true);
    expect(result).toEqual({ ok: false, code: "DELETED", targetId: "u2" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("批量降权最后一个有效 admin → LAST_ADMIN 整批拒绝", async () => {
    selectQueue = [[row("u1", { role: "admin" })], [{ id: "u1" }]];
    const result = await batchUpdateUserRolesTx(["u1"], "normal-user");
    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("admin 集充足时降权成功 → affected=目标数", async () => {
    selectQueue = [[row("u1", { role: "admin" })], [{ id: "u1" }, { id: "u2" }]];
    const result = await batchUpdateUserRolesTx(["u1"], "normal-user");
    expect(result).toEqual({ ok: true, affected: 1 });
    expect(txUpdate).toHaveBeenCalled();
  });

  it("批量禁用成功 → 逐条写并返回 affected（含凭证吊销原语调用）", async () => {
    selectQueue = [[row("u1"), row("u2")]];
    const result = await batchSetUsersBannedTx(["u2", "u1"], true, "违规");
    expect(result).toEqual({ ok: true, affected: 2 });
    // 每目标一次 users 行写入（其余 update 为凭证吊销的 apikey/sessions 写入）
    const userWrites = txUpdate.mock.calls.filter(([table]) => table === users);
    expect(userWrites).toHaveLength(2);
  });

  it("批量软删：ID 去重后按升序锁行（affected=去重数）", async () => {
    selectQueue = [[row("u1"), row("u2")]];
    const result = await batchDeleteUsersTx(["u2", "u1", "u2"]);
    expect(result).toEqual({ ok: true, affected: 2 });
    expect(mockPurgeStorage.mock.calls.map(([id]) => id).toSorted()).toEqual(["u1", "u2"]);
  });
});
