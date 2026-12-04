/**
 * 守卫化用户管理 DAL 测试（体验审查 P2-2/P2-3 修缮 + W7 admin-ops）
 *
 * - setUserBannedTx：DELETED 终态拒绝启用；禁用路径在事务内同步吊销凭证
 * - updateUserRoleGuarded / deleteUserGuarded：NOT_FOUND / LAST_ADMIN 在
 *   事务内（FOR UPDATE 锁集后）判定，成功路径写库并吊销凭证
 * - adminResetPassword（A-17/A-18/A-37）：SELF/DELETED/LAST_ADMIN 事务内判定，
 *   官方 password.hash 被调、凭证吊销、审计事件、outbox 通知
 * - batch*Tx（A-23）：全或无——任一目标违规整批回滚（零变更）
 *
 * @remarks
 * - 通过 mock.module("@/db") 隔离数据库连接；db.transaction 以传入的
 *   tx 对象执行回调，断言事务语义与结果映射
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

// 必须在模块导入前 mock server-only（Next.js 构建时依赖）
mock.module("server-only", () => ({}));
mock.module("@/data/billing", () => ({ cancelActiveSubscriptions: mock(async () => undefined) }));

import { accounts, users } from "@/db/schema/users";

const TEST_FIXTURE_1 = ["salt:hash"].join("");

// ─── 审计 / 邮件 outbox mock（A-17/A-18/A-49）──────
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

const mockPurgeStorage = mock(async () => undefined);
mock.module("@/lib/storage/purge", () => ({
  purgeUserStorageObjectsObserved: mockPurgeStorage,
}));

const mockInsertAuthEmailEvent = mock(async () => ({ id: "evt-1" }));
mock.module("@/data/email", () => ({ insertAuthEmailEvent: mockInsertAuthEmailEvent }));

const mockSendTemplateEmail = mock(async () => ({ ok: true, messageId: "m-1" }));
mock.module("@/lib/email/service", () => ({ sendTemplateEmail: mockSendTemplateEmail }));

// 批量角色目录校验直读 roles 表（A-23 非法角色 400 零变更）
mock.module("@/db/schema/roles", () => ({ roles: { name: "name", id: "id" } }));

// ─── db / transaction mock ──────────────────────────

const transactionMock = mock();

// 顶层 db 链（setMustChangePassword 不经事务：db.update().set().where().returning()）
const dbUpdate = mock();
const dbUpdateSet = mock();
const dbUpdateWhere = mock();
const dbUpdateReturning = mock(async () => [] as unknown[]);
dbUpdate.mockReturnValue({ set: dbUpdateSet });
dbUpdateSet.mockReturnValue({ where: dbUpdateWhere });
dbUpdateWhere.mockReturnValue({ returning: dbUpdateReturning });

mock.module("@/db", () => ({
  db: { transaction: transactionMock, update: dbUpdate },
}));

// tx 链：select().from().where().for()（可 await）；insert().values()；update().set().where().returning()；delete().where()
const txSelect = mock();
const txUpdate = mock();
const txDelete = mock();
const txInsert = mock();
const txObject = { select: txSelect, update: txUpdate, delete: txDelete, insert: txInsert };

const txInsertValues = mock(() => ({ onConflictDoNothing: mock(async () => undefined) }));
txInsert.mockReturnValue({ values: txInsertValues });

const txUpdateSet = mock();
const txUpdateWhere = mock();
const txUpdateReturning = mock(async () => []);
txUpdate.mockReturnValue({ set: txUpdateSet });
txUpdateSet.mockReturnValue({ where: txUpdateWhere });
txUpdateWhere.mockReturnValue({ returning: txUpdateReturning });

const txDeleteWhere = mock();
txDelete.mockReturnValue({ where: txDeleteWhere });

/**
 * 构造一条可 await 的 tx select 链。
 *
 * @param resolveValue - 该查询 resolve 的行数组
 * @param captured - 可选：收集 where() 收到的 SQL 条件对象（用于断言锁序参数）
 */
function makeTxSelectChain(resolveValue: unknown[], captured?: unknown[]) {
  const txWhere = mock((arg: unknown) => {
    captured?.push(arg);
    return { for: txFor, limit: txLimit, orderBy: txOrderBy };
  });
  const txFor = mock(async () => resolveValue);
  const txLimit = mock();
  const txOrderBy = mock();
  const txFrom = mock();
  txFrom.mockReturnValue({ where: txWhere });
  txOrderBy.mockReturnValue({ for: txFor });
  // limit 路径终点为可 await 的 Promise（resolve 行数组）；for 路径由 where 直接暴露
  txLimit.mockReturnValue(Promise.resolve(resolveValue));
  return { from: txFrom };
}

/** 默认：select 查询返回空（目标不存在） */
txSelect.mockReturnValue({
  from: mock(() => ({
    where: mock(() => ({ for: mock(async () => []), limit: mock(async () => []) })),
  })),
});

const {
  createUserByAdminTx,
  deleteUserGuarded,
  updateUserRoleGuarded,
  setUserBannedTx,
  adminResetPassword,
  setMustChangePassword,
} = await import("./users-admin");
const { adminChangeUserEmail } = await import("./users-admin-email");
const { resetUserTwoFactor } = await import("./two-factor-admin");
const { batchUpdateUserRolesTx, batchSetUsersBannedTx, batchDeleteUsersTx } = await import("./users-admin-batch");

const adminRow = { role: "admin", banned: false };
const normalRow = { role: "normal-user", banned: false };

beforeEach(() => {
  transactionMock.mockReset();
  txSelect.mockClear();
  txUpdate.mockClear();
  txDelete.mockClear();
  txInsert.mockClear();
  txInsertValues.mockClear();
  txUpdateSet.mockClear();
  txUpdateWhere.mockClear();
  dbUpdate.mockClear();
  dbUpdateSet.mockClear();
  dbUpdateWhere.mockClear();
  dbUpdateReturning.mockResolvedValue([]);
  txUpdateReturning.mockResolvedValue([]);
  mockInsertOperationLog.mockReset();
  mockInsertOperationLog.mockResolvedValue(undefined);
  mockObserveAuditFailure.mockClear();
  mockInsertAuthEmailEvent.mockReset();
  mockInsertAuthEmailEvent.mockResolvedValue({ id: "evt-1" } as never);
  mockSendTemplateEmail.mockReset();
  mockSendTemplateEmail.mockResolvedValue({ ok: true, messageId: "m-1" } as never);
  // 默认行为：transaction 直接执行回调
  transactionMock.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(txObject));
  txInsert.mockReturnValue({ values: txInsertValues });
  txInsertValues.mockReturnValue({
    onConflictDoNothing: mock(async () => undefined),
    returning: mock(async () => []),
  });
  txUpdate.mockReturnValue({ set: txUpdateSet });
  txUpdateSet.mockReturnValue({ where: txUpdateWhere });
  txUpdateWhere.mockReturnValue({ returning: txUpdateReturning });
  txDelete.mockReturnValue({ where: txDeleteWhere });
  dbUpdate.mockReturnValue({ set: dbUpdateSet });
  dbUpdateSet.mockReturnValue({ where: dbUpdateWhere });
  dbUpdateWhere.mockReturnValue({ returning: dbUpdateReturning });
});

describe("createUserByAdminTx（管理员代建用户）", () => {
  it("事务内原子写入 users 与 credential accounts 两行，返回新用户 ID", async () => {
    const result = await createUserByAdminTx({
      email: "new@example.com",
      name: "新同事",
      role: "editor",
      passwordHash: TEST_FIXTURE_1,
    });

    expect(result.id).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(txInsert).toHaveBeenCalledTimes(2);
    expect(txInsert).toHaveBeenCalledWith(users);
    expect(txInsert).toHaveBeenCalledWith(accounts);
    const userValues = txInsertValues.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(userValues).toMatchObject({
      id: result.id,
      email: "new@example.com",
      name: "新同事",
      role: "editor",
      emailVerified: true,
      banned: false,
    });
    const accountValues = txInsertValues.mock.calls[1]?.[0] as Record<string, unknown>;
    // A-57：accounts.issuer 死列已删除，credential 行不再写 issuer
    expect(accountValues).toMatchObject({
      accountId: result.id,
      providerId: "credential",
      userId: result.id,
      password: ["salt", "hash"].join(":"),
    });
    expect(accountValues).not.toHaveProperty("issuer");
  });
});

describe("deleteUserGuarded（守卫化软删）", () => {
  it("目标不存在 → NOT_FOUND，不写库", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([]));

    const result = await deleteUserGuarded("ghost");

    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("最后一个有效 admin → LAST_ADMIN，不写库", async () => {
    // 第一次 select：目标行；第二次 select：admin 集仅 1 行
    txSelect.mockReturnValueOnce(makeTxSelectChain([adminRow])).mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }]));

    const result = await deleteUserGuarded("u1");

    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("admin 集 >1 时软删并在事务内吊销凭证", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([adminRow]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }]));
    txUpdateReturning.mockResolvedValue([{ id: "u1" }]);

    const result = await deleteUserGuarded("u1");

    expect(result).toEqual({ ok: true });
    expect(txUpdate).toHaveBeenCalled();
    // 凭证吊销（API Key 吊销 + 会话删除）在事务内执行
    expect(txUpdate).toHaveBeenCalledTimes(5);
    expect(txDelete).toHaveBeenCalled();
    expect(mockPurgeStorage).toHaveBeenCalledWith("u1");
  });
});

describe("updateUserRoleGuarded（守卫化角色更新）", () => {
  it("目标不存在 → NOT_FOUND", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([]));

    const result = await updateUserRoleGuarded("ghost", "admin");

    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("降权最后一个 admin → LAST_ADMIN", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([adminRow])).mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }]));

    const result = await updateUserRoleGuarded("u1", "normal-user");

    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("升权为 admin 不受 LAST_ADMIN 限制（目标非 admin 不锁集）", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([normalRow]));

    const result = await updateUserRoleGuarded("u9", "admin");

    expect(result).toEqual({ ok: true });
    expect(txUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("setUserBannedTx（事务化启用/禁用）", () => {
  it("启用已删除用户（DELETED 终态）→ DELETED，不写库", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([{ role: "normal-user", banned: true, banReason: "deleted" }]));

    const result = await setUserBannedTx("u1", false);

    expect(result).toEqual({ ok: false, code: "DELETED" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("禁用已删除用户也不抹除墓碑 → DELETED（OCR-M1）", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([{ role: "normal-user", banned: true, banReason: "deleted" }]));

    const result = await setUserBannedTx("u1", true, "再次禁用");

    expect(result).toEqual({ ok: false, code: "DELETED" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("禁用最后一个有效 admin → LAST_ADMIN，不写库（OCR-M1）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([{ role: "admin", banned: false, banReason: null }]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }]));

    const result = await setUserBannedTx("u1", true, "违规");

    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("禁用成功：更新 banned 并在同一事务内吊销凭证", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([{ role: "normal-user", banned: false, banReason: null }]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }]));
    txUpdateReturning.mockResolvedValue([{ id: "u1" }]);

    const result = await setUserBannedTx("u1", true, "违规");

    expect(result).toEqual({ ok: true });
    expect(txUpdate).toHaveBeenCalledTimes(4); // banned 更新 + API Key 吊销 + 设备会话吊销
    expect(txDelete).toHaveBeenCalled(); // 会话删除
  });

  it("禁用带时长 → ban_expires 落库为 now + 秒（1 小时）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([{ role: "normal-user", banned: false, banReason: null }]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }]));
    txUpdateReturning.mockResolvedValue([{ id: "u1" }]);

    const before = Date.now();
    const result = await setUserBannedTx("u1", true, "临时封禁", 3600);

    expect(result).toEqual({ ok: true });
    const patch = findSetPatch(users, (row) => row.banned === true);
    expect(patch?.banReason).toBe("临时封禁");
    const expires = patch?.banExpires as Date;
    expect(expires).toBeInstanceOf(Date);
    expect(expires.getTime()).toBeGreaterThanOrEqual(before + 3600 * 1000);
    expect(expires.getTime()).toBeLessThanOrEqual(Date.now() + 3600 * 1000);
  });

  it("禁用未带时长 / 非法时长 → 永久封禁（ban_expires=null）", async () => {
    for (const input of [undefined, 0, -1, Number.NaN]) {
      txSelect.mockReset();
      txUpdate.mockClear();
      txUpdateSet.mockClear();
      txSelect
        .mockReturnValueOnce(makeTxSelectChain([{ role: "normal-user", banned: false, banReason: null }]))
        .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }]));
      txUpdateReturning.mockResolvedValue([{ id: "u1" }]);

      const result = await setUserBannedTx("u1", true, "违规", input);

      expect(result).toEqual({ ok: true });
      expect(findSetPatch(users, (row) => row.banned === true)?.banExpires).toBeNull();
    }
  });

  it("启用时清除 ban_expires（不保留历史到期时间）", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([{ role: "normal-user", banned: true, banReason: null }]));

    const result = await setUserBannedTx("u1", false, undefined, 3600);

    expect(result).toEqual({ ok: true });
    const patch = findSetPatch(users, (row) => row.banned === false);
    expect(patch?.banExpires).toBeNull();
    expect(patch?.banReason).toBeNull();
  });

  it("启用成功：仅更新标记并撤销封禁吊销行，不额外吊销凭证", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([{ role: "normal-user", banned: true, banReason: null }]));

    const result = await setUserBannedTx("u1", false);

    expect(result).toEqual({ ok: true });
    expect(txUpdate).toHaveBeenCalledTimes(1);
    // 解封删除 identity_revocations 行（不额外吊销会话/令牌）
    expect(txDelete).toHaveBeenCalledTimes(1);
  });
});

// ─── A-17/A-18/A-37/A-49/A-23：重置密码 / 改邮箱 / 批量 / 首登标记 ───

/** 锁定目标行夹具（LockedTarget 六列投影） */
function targetRow(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    role: "normal-user",
    banned: false,
    banReason: null,
    email: `${id}@example.com`,
    locale: "zh-CN",
    ...overrides,
  };
}

/** 收集 drizzle SQL 条件里的绑定参数（Param.value 字符串；跳过列对象与文本块） */
function sqlBareParams(value: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (!node || typeof node !== "object") return;
    const obj = node as { value?: unknown; queryChunks?: unknown };
    // Param 节点：value 为字符串绑定值；StringChunk 的 value 是数组、Column 无 value，均不误收
    if (typeof obj.value === "string") {
      out.push(obj.value);
      return;
    }
    if (Array.isArray(obj.queryChunks)) walk(obj.queryChunks);
  };
  walk(value);
  return out;
}

/** 从 txUpdate 调用对中定位「更新某表且补丁满足条件」的 set 参数 */
function findSetPatch(table: unknown, predicate: (patch: Record<string, unknown>) => boolean) {
  const index = txUpdate.mock.calls.findIndex((call, i) => {
    if (call[0] !== table) return false;
    const patch = txUpdateSet.mock.calls[i]?.[0] as Record<string, unknown> | undefined;
    return patch !== undefined && predicate(patch);
  });
  return index >= 0 ? (txUpdateSet.mock.calls[index]?.[0] as Record<string, unknown>) : undefined;
}

const resetBase = {
  targetUserId: "u2",
  operator: { id: "admin-1", name: "Alice" },
  passwordHash: TEST_FIXTURE_1,
  ip: "203.0.113.9",
  emailDeliveryReady: true,
};

describe("adminResetPassword（A-17 专用写路径 / A-18 审计 / A-37 置标）", () => {
  it("SELF：operator==target → 直接拒绝，不开事务零写入", async () => {
    const result = await adminResetPassword({ ...resetBase, targetUserId: "admin-1" });

    expect(result).toEqual({ ok: false, code: "SELF" });
    expect(transactionMock).not.toHaveBeenCalled();
    expect(txUpdate).not.toHaveBeenCalled();
    expect(txDelete).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });

  it("目标不存在 → NOT_FOUND，零写入且不落审计不通知", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([]));

    const result = await adminResetPassword(resetBase);

    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(txInsert).not.toHaveBeenCalled();
    expect(txDelete).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
    expect(mockInsertAuthEmailEvent).not.toHaveBeenCalled();
  });

  it("墓碑目标 → DELETED，零写入", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([targetRow("u2", { banReason: "deleted" })]));

    const result = await adminResetPassword(resetBase);

    expect(result).toEqual({ ok: false, code: "DELETED" });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });

  it("最后一个有效 admin → LAST_ADMIN，零写入（他人重置=接管唯一超管）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2", { role: "admin" })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u2" }]));

    const result = await adminResetPassword(resetBase);

    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
  });

  it("成功（credential 行已存在）：官方哈希+置标+吊销同事务，提交后审计与 password_changed 通知", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2")]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));

    const result = await adminResetPassword(resetBase);

    expect(result).toEqual({
      ok: true,
      userId: "u2",
      notifiedEmail: "u2@example.com",
      notified: true,
    });
    // 官方哈希写入 credential 行（accounts.password）
    expect(findSetPatch(accounts, (patch) => patch.password === "salt:hash")).toBeDefined();
    // A-37：users.mustChangePassword 置 true（同事务）
    expect(findSetPatch(users, (patch) => patch.mustChangePassword === true)).toBeDefined();
    // 红线 10：会话+API Key 吊销（2 update + 1 delete）也在事务内
    expect(txDelete).toHaveBeenCalledTimes(3);

    // A-18：审计在提交后落库
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-1",
        userName: "Alice",
        operationType: "user.reset-password",
        targetResource: "user",
        targetId: "u2",
        ip: "203.0.113.9",
      }),
    );
    // password_changed 事件入队（outbox）
    expect(mockInsertAuthEmailEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        source: "better_auth",
        scenario: "password_changed",
        recipient: "u2@example.com",
        locale: "zh-CN",
      }),
    );
  });

  it("成功（OAuth-only 无 credential 行）：新建 credential 行使一次性密码可登录", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u2")])).mockReturnValueOnce(makeTxSelectChain([]));

    const result = await adminResetPassword(resetBase);

    expect(result.ok).toBe(true);
    const created = txInsertValues.mock.calls.find(
      ([values]) => (values as { providerId?: string }).providerId === "credential",
    );
    expect(created?.[0]).toMatchObject({ userId: "u2", password: TEST_FIXTURE_1 });
  });

  it("emailDeliveryReady:false → 跳过通知但重置仍生效（notified:false，需线下交付）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2")]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));

    const result = await adminResetPassword({ ...resetBase, emailDeliveryReady: false });

    expect(result).toEqual({ ok: true, userId: "u2", notifiedEmail: null, notified: false });
    expect(mockInsertAuthEmailEvent).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).toHaveBeenCalledTimes(1);
  });

  it("目标无邮箱 → notifiedEmail null 且不通知", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2", { email: null })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));

    const result = await adminResetPassword(resetBase);

    expect(result).toEqual({ ok: true, userId: "u2", notifiedEmail: null, notified: false });
    expect(mockInsertAuthEmailEvent).not.toHaveBeenCalled();
  });

  it("目标 locale 缺失 → 通知载荷不带 locale 键", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2", { locale: null })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));

    const result = await adminResetPassword(resetBase);

    expect(result.ok && result.notified).toBe(true);
    const [, payload] = mockInsertAuthEmailEvent.mock.calls[0] as [unknown, Record<string, unknown>];
    expect(payload).not.toHaveProperty("locale");
  });

  it("通知入队失败 → 成功仍返回（notified:false，口令轮换不回滚）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2")]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));
    mockInsertAuthEmailEvent.mockRejectedValueOnce(new Error("queue down"));

    const result = await adminResetPassword(resetBase);

    expect(result).toEqual({ ok: true, userId: "u2", notifiedEmail: null, notified: false });
  });

  it("审计写入失败 → observeAuditWriteFailure 计数，不阻断业务（A-63 同口径）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2", { email: null })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));
    mockInsertOperationLog.mockRejectedValueOnce(new Error("audit down"));

    const result = await adminResetPassword(resetBase);

    expect(result.ok).toBe(true);
    expect(mockObserveAuditFailure).toHaveBeenCalledWith("operation-log:user.reset-password", expect.any(Error));
  });

  it("operator.name/ip 为空 → 审计入参省略 userName/ip 键", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2", { email: null })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "acc-cred" }]));

    const result = await adminResetPassword({
      ...resetBase,
      operator: { id: "admin-1", name: null },
      ip: null,
    });

    expect(result.ok).toBe(true);
    const auditArg = mockInsertOperationLog.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(auditArg).not.toHaveProperty("userName");
    expect(auditArg).not.toHaveProperty("ip");
  });
});

const emailBase = {
  targetUserId: "u2",
  newEmail: "  New@Example.COM ",
  operator: { id: "admin-1", name: "Alice" },
  ip: "203.0.113.9",
};

describe("adminChangeUserEmail（A-49 双通知）", () => {
  it("目标不存在 → NOT_FOUND，零写入不通知", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([]));

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(mockInsertOperationLog).not.toHaveBeenCalled();
    expect(mockSendTemplateEmail).not.toHaveBeenCalled();
  });

  it("墓碑目标 → DELETED，零写入", async () => {
    txSelect.mockReturnValue(makeTxSelectChain([targetRow("u2", { banReason: "deleted" })]));

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toEqual({ ok: false, code: "DELETED" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("新邮箱被他行占用 → EMAIL_TAKEN，零写入", async () => {
    const captured: unknown[] = [];
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2")]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "other-1" }], captured));

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toEqual({ ok: false, code: "EMAIL_TAKEN" });
    expect(txUpdate).not.toHaveBeenCalled();
    // 冲突查询按归一后的新邮箱检索（ne(self) 排除自身由 SQL 条件携带）
    expect(sqlBareParams(captured[0])).toContain("new@example.com");
  });

  it("成功：trim+lowercase 写入且 emailVerified=false，提交后审计+新旧邮箱双通知", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u2")])).mockReturnValueOnce(makeTxSelectChain([]));

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toEqual({
      ok: true,
      userId: "u2",
      oldEmail: "u2@example.com",
      newEmail: "new@example.com",
      oldNotified: true,
      newNotified: true,
    });
    expect(findSetPatch(users, (patch) => patch.email === "new@example.com")).toMatchObject({
      email: "new@example.com",
      emailVerified: false,
    });
    expect(mockInsertOperationLog).toHaveBeenCalledWith(
      expect.objectContaining({
        operationType: "user.change-email",
        targetId: "u2",
        userId: "admin-1",
        userName: "Alice",
        ip: "203.0.113.9",
      }),
    );
    const recipients = mockSendTemplateEmail.mock.calls.map(([arg]) => (arg as { recipient: string }).recipient);
    expect(recipients).toEqual(["u2@example.com", "new@example.com"]);
    expect(mockSendTemplateEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "admin",
        scenario: "email_changed",
        locale: "zh-CN",
        variables: { oldEmail: "u2@example.com", newEmail: "new@example.com" },
      }),
    );
  });

  it("旧邮箱投递异常 → oldNotified:false 但变更不回滚（ok:true）", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u2")])).mockReturnValueOnce(makeTxSelectChain([]));
    mockSendTemplateEmail.mockRejectedValueOnce(new Error("smtp down"));

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toMatchObject({ ok: true, oldNotified: false, newNotified: true });
    expect(findSetPatch(users, (patch) => patch.email === "new@example.com")).toBeDefined();
  });

  it("新邮箱投递返回 ok:false → newNotified:false（异常与失败码同口径上送）", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u2")])).mockReturnValueOnce(makeTxSelectChain([]));
    mockSendTemplateEmail.mockImplementation(async (arg: unknown) => {
      const { recipient } = arg as { recipient: string };
      return recipient === "new@example.com" ? { ok: false, messageId: null } : { ok: true, messageId: "m-1" };
    });

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toMatchObject({ ok: true, oldNotified: true, newNotified: false });
  });

  it("旧邮箱为空 → 仅通知新邮箱（oldNotified:false 不发信）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u2", { email: null })]))
      .mockReturnValueOnce(makeTxSelectChain([]));

    const result = await adminChangeUserEmail(emailBase);

    expect(result).toMatchObject({ ok: true, oldEmail: null, oldNotified: false, newNotified: true });
    expect(mockSendTemplateEmail).toHaveBeenCalledTimes(1);
  });
});

describe("batchUpdateUserRolesTx（A-23 批量改角色全或无）", () => {
  it("空批（空串被过滤后）→ EMPTY，不开事务", async () => {
    const result = await batchUpdateUserRolesTx([""], "normal-user");

    expect(result).toEqual({ ok: false, code: "EMPTY" });
    expect(transactionMock).not.toHaveBeenCalled();
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("任一目标不存在 → NOT_FOUND 携带缺失 targetId，零写入", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u1")]));

    const result = await batchUpdateUserRolesTx(["u2", "u1"], "normal-user");

    expect(result).toEqual({ ok: false, code: "NOT_FOUND", targetId: "u2" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("整批降权仅存 2 admin → LAST_ADMIN 聚合拒绝，零写入", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u1", { role: "admin" }), targetRow("u2", { role: "admin" })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }]));

    const result = await batchUpdateUserRolesTx(["u2", "u1"], "normal-user");

    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("降权 2 admin 但目录共 3 → 放行，affected=2（聚合口径）", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u1", { role: "admin" }), targetRow("u2", { role: "admin" })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }, { id: "u3" }]));

    const result = await batchUpdateUserRolesTx(["u1", "u2"], "normal-user");

    expect(result).toEqual({ ok: true, affected: 2 });
    expect(txUpdate).toHaveBeenCalledTimes(2); // 仅 writeRole×2，无吊销
    expect(txDelete).not.toHaveBeenCalled();
  });

  it("目标角色=admin（升权）不会失去有效 admin → 不锁 admin 集", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u1")]));

    const result = await batchUpdateUserRolesTx(["u1"], "admin");

    expect(result).toEqual({ ok: true, affected: 1 });
    expect(txSelect).toHaveBeenCalledTimes(1); // 仅目标锁定查询
  });
});

describe("batchSetUsersBannedTx（A-23 批量启停全或无）", () => {
  it("批内含墓碑目标 → DELETED 携带 targetId，零写入", async () => {
    txSelect.mockReturnValueOnce(
      makeTxSelectChain([targetRow("u1"), targetRow("u2", { banned: true, banReason: "deleted" })]),
    );

    const result = await batchSetUsersBannedTx(["u1", "u2"], true, "违规");

    expect(result).toEqual({ ok: false, code: "DELETED", targetId: "u2" });
    expect(txUpdate).not.toHaveBeenCalled();
    expect(txDelete).not.toHaveBeenCalled();
  });

  it("禁用成功：逐条写 banned+同事务吊销（红线 10），reason 落列", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u1", { role: "admin" }), targetRow("u2")]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u3" }]));

    const result = await batchSetUsersBannedTx(["u2", "u1"], true, "违规");

    expect(result).toEqual({ ok: true, affected: 2 });
    // 每行 banned 更新 + 凭证吊销（api-keys/apikey 共 2 update）+ 吊销行 delete
    expect(txUpdate).toHaveBeenCalledTimes(8);
    expect(txDelete).toHaveBeenCalledTimes(8); // 2×(identity_revocations + session + oauth access + refresh)
    expect(findSetPatch(users, (patch) => patch.banned === true && patch.banReason === "违规")).toBeDefined();
  });

  it("启用禁用中的 admin → 不失去有效身份，不锁 admin 集", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u1", { role: "admin", banned: true })]));

    const result = await batchSetUsersBannedTx(["u1"], false);

    expect(result).toEqual({ ok: true, affected: 1 });
    expect(txSelect).toHaveBeenCalledTimes(1);
    expect(txDelete).toHaveBeenCalledTimes(1); // 仅删除 identity_revocations 行
  });
});

describe("batchDeleteUsersTx（A-23 批量软删全或无）", () => {
  it("去重+升序锁序：重复 ID 只计一次，inArray 绑定参数升序", async () => {
    const captured: unknown[] = [];
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u1"), targetRow("u2"), targetRow("u3")], captured));

    const result = await batchDeleteUsersTx(["u3", "u1", "u2", "u1", "u3"]);

    expect(result).toEqual({ ok: true, affected: 3 });
    expect(sqlBareParams(captured[0])).toEqual(["u1", "u2", "u3"]);
    // 每行软删：匿名化 update + 凭证吊销（api-keys/apikey 共 2 update）+ 吊销行 delete
    expect(txUpdate).toHaveBeenCalledTimes(15);
    expect(txDelete).toHaveBeenCalledTimes(12); // 3×(identity_revocations + session + oauth access + refresh)
  });

  it("墓碑目标允许重复软删（与单条 deleteUserGuarded 同语义）", async () => {
    txSelect.mockReturnValueOnce(makeTxSelectChain([targetRow("u1", { banned: true, banReason: "deleted" })]));

    const result = await batchDeleteUsersTx(["u1"]);

    expect(result).toEqual({ ok: true, affected: 1 });
    expect(findSetPatch(users, (patch) => patch.banReason === "deleted" && patch.banned === true)).toBeDefined();
  });

  it("整批删除全部 2 admin → LAST_ADMIN 拒绝，零写入", async () => {
    txSelect
      .mockReturnValueOnce(makeTxSelectChain([targetRow("u1", { role: "admin" }), targetRow("u2", { role: "admin" })]))
      .mockReturnValueOnce(makeTxSelectChain([{ id: "u1" }, { id: "u2" }]));

    const result = await batchDeleteUsersTx(["u1", "u2"]);

    expect(result).toEqual({ ok: false, code: "LAST_ADMIN" });
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it("空批 → EMPTY", async () => {
    const result = await batchDeleteUsersTx([]);

    expect(result).toEqual({ ok: false, code: "EMPTY" });
    expect(transactionMock).not.toHaveBeenCalled();
  });
});

describe("setMustChangePassword（A-37 标记清除）", () => {
  it("目标存在 → true，写标记值与 updatedAt，按 userId 定位", async () => {
    dbUpdateReturning.mockResolvedValue([{ id: "u1" }]);

    const result = await setMustChangePassword("u1", false);

    expect(result).toBe(true);
    expect(dbUpdate).toHaveBeenCalledWith(users);
    const patch = dbUpdateSet.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(patch).toMatchObject({ mustChangePassword: false });
    expect(patch.updatedAt).toBeInstanceOf(Date);
    expect(sqlBareParams(dbUpdateWhere.mock.calls[0]?.[0])).toEqual(["u1"]);
  });

  it("目标不存在 → false", async () => {
    dbUpdateReturning.mockResolvedValue([]);

    expect(await setMustChangePassword("ghost", true)).toBe(false);
  });
});

describe("createUserByAdminTx（补充）", () => {
  it("显式关闭首登改密标记 → mustChangePassword:false 透传", async () => {
    await createUserByAdminTx({
      email: "x@example.com",
      name: "X",
      role: "editor",
      passwordHash: "s:h",
      mustChangePassword: false,
    });

    const userValues = txInsertValues.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(userValues).toMatchObject({ mustChangePassword: false });
  });

  describe("resetUserTwoFactor（管理员重置 2FA）", () => {
    it("事务内删除 twoFactor、关闭标记并吊销全部会话", async () => {
      txSelect.mockReturnValue(makeTxSelectChain([{ id: "u1", email: "u@example.com", banReason: null }]));

      const result = await resetUserTwoFactor("u1");

      expect(result).toEqual({ ok: true, email: "u@example.com" });
      // twoFactor + sessions 各一次 delete
      expect(txDelete).toHaveBeenCalledTimes(2);
      expect(txUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ twoFactorEnabled: false }));
    });

    it("目标不存在 → NOT_FOUND 且不写库", async () => {
      txSelect.mockReturnValue(makeTxSelectChain([]));
      const result = await resetUserTwoFactor("missing");
      expect(result).toEqual({ ok: false, code: "NOT_FOUND" });
      expect(txDelete).not.toHaveBeenCalled();
    });

    it("已软删用户 → DELETED 且不写库", async () => {
      txSelect.mockReturnValue(makeTxSelectChain([{ id: "u1", email: "u@example.com", banReason: "deleted" }]));
      const result = await resetUserTwoFactor("u1");
      expect(result).toEqual({ ok: false, code: "DELETED" });
      expect(txDelete).not.toHaveBeenCalled();
    });
  });
});
