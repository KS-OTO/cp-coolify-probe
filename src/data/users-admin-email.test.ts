/**
 * A-49 管理员改邮箱（users-admin-email）：事务内 NOT_FOUND / DELETED /
 * EMAIL_TAKEN 判定 + 提交后双通知与审计。
 *
 * @remarks
 * 通过 mock.module("@/db") 以假事务执行回调；tx.select 按队列返回行集
 * （第一次=lockTarget 的 FOR UPDATE，第二次=新邮箱冲突查询）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

mock.module("server-only", () => ({}));

const mockInsertOperationLog = mock(async () => {});
const mockObserveAuditFailure = mock(() => {});
mock.module("@/data/audit-logs", () => ({
  AUDIT_OPERATION: {
    USER_UPDATE: "user.update",
    USER_RESET_PASSWORD: "user.reset-password",
    USER_CHANGE_EMAIL: "user.change-email",
  },
  insertOperationLog: mockInsertOperationLog,
  observeAuditWriteFailure: mockObserveAuditFailure,
}));

mock.module("@/data/email", () => ({ insertAuthEmailEvent: mock(async () => ({ id: "evt-1" })) }));

const mockSendTemplateEmail = mock(async (_input: unknown): Promise<{ ok: boolean; messageId?: string }> => ({
  ok: true,
  messageId: "m-1",
}));
mock.module("@/lib/email/service", () => ({ sendTemplateEmail: mockSendTemplateEmail }));

mock.module("@/db/schema/roles", () => ({ roles: { name: "name", id: "id" } }));

// ─── db / transaction mock ──────────────────────────
/** 每次 tx.select 从队列取一组行（按 SQL 执行顺序） */
let selectQueue: unknown[][] = [];

const txSelect = mock(() => {
  const rows = selectQueue.shift() ?? [];
  const from = mock(() => ({
    where: mock(() => ({
      for: mock(async () => rows),
      limit: mock(async () => rows),
    })),
  }));
  return { from };
});

const txUpdateSet = mock();
const txUpdateWhere = mock();
txUpdateSet.mockReturnValue({ where: txUpdateWhere });
const txUpdate = mock(() => ({ set: txUpdateSet }));
txUpdateWhere.mockReturnValue(Promise.resolve(undefined));

const transactionMock = mock(async (cb: (tx: unknown) => unknown) =>
  cb({ select: txSelect, update: txUpdate, delete: mock(), insert: mock() }),
);

mock.module("@/db", () => ({ db: { transaction: transactionMock, update: mock() } }));

const TARGET = {
  id: "u1",
  role: "normal-user",
  banned: false,
  banReason: null as string | null,
  email: "old@example.com" as string | null,
  locale: "zh-CN" as string | null,
};

beforeEach(() => {
  selectQueue = [];
  txSelect.mockClear();
  txUpdate.mockClear();
  txUpdateSet.mockClear();
  mockInsertOperationLog.mockClear();
  mockObserveAuditFailure.mockClear();
  mockSendTemplateEmail.mockClear();
  mockSendTemplateEmail.mockResolvedValue({ ok: true, messageId: "m-1" });
});

const { adminChangeUserEmail } = await import("./users-admin-email");

describe("adminChangeUserEmail（A-49 管理员改邮箱）", () => {
  it("目标不存在 → NOT_FOUND，零通知零审计", async () => {
    selectQueue = [[]];
    const result = await adminChangeUserEmail({
      targetUserId: "ghost",
      newEmail: "new@example.com",
      operator: { id: "admin-1" },
    });
    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(mockSendTemplateEmail).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });

  it("墓碑目标（DELETED 终态）→ DELETED 拒绝", async () => {
    selectQueue = [[{ ...TARGET, banned: true, banReason: "deleted" }]];
    const result = await adminChangeUserEmail({
      targetUserId: "u1",
      newEmail: "new@example.com",
      operator: { id: "admin-1" },
    });
    expect(result).toEqual({ ok: false, code: "DELETED" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("新邮箱已被他人占用 → EMAIL_TAKEN，零写入零通知", async () => {
    selectQueue = [[TARGET], [{ id: "u2" }]];
    const result = await adminChangeUserEmail({
      targetUserId: "u1",
      newEmail: "taken@example.com",
      operator: { id: "admin-1" },
    });
    expect(result).toEqual({ ok: false, code: "EMAIL_TAKEN" });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(mockSendTemplateEmail).not.toHaveBeenCalled();
  });

  it("成功：写新邮箱并置 emailVerified=false，审计 + 旧/新双通知", async () => {
    selectQueue = [[TARGET], []];
    const result = await adminChangeUserEmail({
      targetUserId: "u1",
      newEmail: "  NEW@Example.com ",
      operator: { id: "admin-1", name: "管理员" },
      ip: "203.0.113.9",
    });
    expect(result).toMatchObject({
      ok: true,
      userId: "u1",
      oldEmail: "old@example.com",
      newEmail: "new@example.com",
      oldNotified: true,
      newNotified: true,
    });
    // 事务内写：归一化邮箱 + 取消验证
    const setArg = txUpdateSet.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(setArg).toMatchObject({ email: "new@example.com", emailVerified: false });
    // 审计（提交后）
    expect(mockInsertOperationLog).toHaveBeenCalledTimes(1);
    expect(mockInsertOperationLog.mock.calls[0]?.[0]).toMatchObject({
      operationType: "user.change-email",
      targetId: "u1",
      ip: "203.0.113.9",
    });
    // 双通知（旧 + 新）
    expect(mockSendTemplateEmail).toHaveBeenCalledTimes(2);
    const recipients = mockSendTemplateEmail.mock.calls.map((call) => (call[0] as { recipient: string }).recipient);
    expect(recipients.toSorted()).toEqual(["new@example.com", "old@example.com"]);
  });

  it("通知失败不回滚变更：结果 ok 且对应 notified=false", async () => {
    selectQueue = [[TARGET], []];
    mockSendTemplateEmail.mockResolvedValueOnce({ ok: false });
    const result = await adminChangeUserEmail({
      targetUserId: "u1",
      newEmail: "new@example.com",
      operator: { id: "admin-1" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.oldNotified).toBe(false);
      expect(result.newNotified).toBe(true);
    }
  });

  it("旧邮箱为空（OAuth 用户）→ oldNotified=false，仍通知新邮箱", async () => {
    selectQueue = [[{ ...TARGET, email: null }], []];
    const result = await adminChangeUserEmail({
      targetUserId: "u1",
      newEmail: "new@example.com",
      operator: { id: "admin-1" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.oldNotified).toBe(false);
      expect(result.newNotified).toBe(true);
    }
    expect(mockSendTemplateEmail).toHaveBeenCalledTimes(1);
  });

  it("审计写入失败仅计数观测，不影响成功结果", async () => {
    selectQueue = [[TARGET], []];
    mockInsertOperationLog.mockRejectedValueOnce(new Error("audit down"));
    const result = await adminChangeUserEmail({
      targetUserId: "u1",
      newEmail: "new@example.com",
      operator: { id: "admin-1" },
    });
    expect(result.ok).toBe(true);
    expect(mockObserveAuditFailure).toHaveBeenCalledTimes(1);
  });
});
