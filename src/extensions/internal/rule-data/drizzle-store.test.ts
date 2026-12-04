/**
 * drizzle-store 单测（issue #110）：伪造 drizzle 链式 builder，
 * 覆盖 store 全部方法与 toDomain/parseCursor 分支（函数 100% 门禁）。
 */
import { describe, expect, it } from "bun:test";

import type { Database, DatabaseTransaction } from "@/db";
import { ruleFiles, users } from "@/db/schema";
import { decodeCursor, encodeCursor } from "@/lib/cursor";

import { createDrizzleRuleDataStore } from "./drizzle-store";
import { RuleDataError, type RuleFileRow } from "./service";

// ─── 伪造 drizzle db（链式 builder + 调用轨迹） ───────────

interface ChainCall {
  op: "select" | "insert" | "update" | "delete";
  from?: unknown;
  join?: unknown;
  joinOn?: unknown;
  where?: unknown;
  orderBy?: unknown[];
  limit?: number | null;
  lock?: string | null;
  values?: unknown;
  set?: unknown;
}

type RowsResolver = (call: ChainCall) => unknown[];

/** 构造链式 thenable 伪造 db（tx 与主库共用 builder 与轨迹） */
function makeDb(resolve: RowsResolver) {
  const calls: ChainCall[] = [];

  function builder(call: ChainCall): unknown {
    /** 记录一次链式调用并返回同一 thenable */
    const record = <K extends keyof ChainCall>(key: K, value: ChainCall[K]) => {
      call[key] = value;
      return b;
    };
    const b = {
      from: (t: unknown) => record("from", t as ChainCall["from"]),
      innerJoin: (t: unknown, on: unknown) => {
        call.join = t;
        call.joinOn = on;
        return b;
      },
      where: (c: unknown) => record("where", c as ChainCall["where"]),
      orderBy: (...cols: unknown[]) => record("orderBy", cols as ChainCall["orderBy"]),
      limit: (n: number) => record("limit", n as ChainCall["limit"]),
      for: (mode: string) => record("lock", mode as ChainCall["lock"]),
      values: (v: unknown) => record("values", v as ChainCall["values"]),
      set: (v: unknown) => record("set", v as ChainCall["set"]),
      // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
      then<T>(onFulfilled?: (rows: unknown[]) => T, onRejected?: (e: unknown) => T): PromiseLike<T> {
        calls.push(call);
        return Promise.resolve(resolve(call)).then(onFulfilled, onRejected);
      },
    };
    return b;
  }

  const db = {
    select: (_projection?: unknown) => builder({ op: "select" }),
    insert: (t: unknown) => builder({ op: "insert", from: t }),
    update: (t: unknown) => builder({ op: "update", from: t }),
    delete: (t: unknown) => builder({ op: "delete", from: t }),
    transaction: async <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => fn(db as unknown as DatabaseTransaction),
  };
  return { db: db as unknown as Database, calls };
}

/** DB 行工厂（Date 形态） */
function dbRow(overrides: Partial<RuleFileRow> = {}): RuleFileRow {
  return {
    id: "f-1",
    userId: "u-1",
    name: "rules.jsonl",
    objectKey: "rule-data/u-1/f-1/v1.jsonl",
    version: 1,
    sizeBytes: 10,
    lineCount: 1,
    sha256: "a".repeat(64),
    lastDeviceId: "dev-1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

// ─── countByUser ─────────────────────────────────────────

describe("createDrizzleRuleDataStore.countByUser", () => {
  it("返回 rows[0].n", async () => {
    const { db, calls } = makeDb(() => [{ n: 3 }]);
    const store = createDrizzleRuleDataStore(db);
    await expect(store.countByUser("u-1")).resolves.toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.op).toBe("select");
    expect(calls[0]!.from).toBe(ruleFiles);
  });

  it("空结果回退 0", async () => {
    const { db } = makeDb(() => []);
    const store = createDrizzleRuleDataStore(db);
    await expect(store.countByUser("u-1")).resolves.toBe(0);
  });
});

// ─── findByName / findById ───────────────────────────────

describe("createDrizzleRuleDataStore.findByName / findById", () => {
  it("findByName：命中 → 领域行（Date 保留）", async () => {
    const { db, calls } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    const row = await store.findByName("u-1", "rules.jsonl");
    expect(row).not.toBeNull();
    expect(row!.id).toBe("f-1");
    expect(row!.createdAt).toBeInstanceOf(Date);
    expect(calls[0]).toMatchObject({ from: ruleFiles, limit: 1 });
  });

  it("findByName：未命中 → null", async () => {
    const { db } = makeDb(() => []);
    const store = createDrizzleRuleDataStore(db);
    await expect(store.findByName("u-1", "nope.jsonl")).resolves.toBeNull();
  });

  it("findById：命中 → 领域行", async () => {
    const { db, calls } = makeDb(() => [dbRow({ id: "f-9" })]);
    const store = createDrizzleRuleDataStore(db);
    const row = await store.findById("f-9");
    expect(row!.id).toBe("f-9");
    expect(calls[0]).toMatchObject({ from: ruleFiles, limit: 1 });
  });

  it("findById：未命中 → null", async () => {
    const { db } = makeDb(() => []);
    const store = createDrizzleRuleDataStore(db);
    await expect(store.findById("missing")).resolves.toBeNull();
  });
});

// ─── listByUser（keyset 分页） ───────────────────────────

describe("createDrizzleRuleDataStore.listByUser", () => {
  it("无 cursor：limit+1 探测，有更多 → nextCursor 为加密不透明串", async () => {
    const rows = [dbRow({ id: "f-1" }), dbRow({ id: "f-2" }), dbRow({ id: "f-3" })];
    const { db, calls } = makeDb(() => rows);
    const store = createDrizzleRuleDataStore(db);
    const page = await store.listByUser("u-1", null, 2);
    expect(page.items.map((r) => r.id)).toEqual(["f-1", "f-2"]);
    expect(page.nextCursor).not.toBeNull();
    expect(page.nextCursor).not.toContain("|");
    expect(decodeCursor(page.nextCursor!)).toMatchObject({
      v: 1,
      at: "2026-01-02T00:00:00.000Z",
      id: "f-2",
    });
    expect(calls[0]).toMatchObject({ from: ruleFiles, limit: 3 });
    expect(calls[0]!.orderBy).toHaveLength(2);
  });

  it("无更多 → nextCursor null", async () => {
    const { db } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    const page = await store.listByUser("u-1", null, 20);
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  it("明文游标（历史格式）→ CURSOR_INVALID", async () => {
    const { db } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    const failure = store.listByUser("u-1", "2026-01-02T00:00:00.000Z|f-1", 20);
    await expect(failure).rejects.toBeInstanceOf(RuleDataError);
    await expect(failure).rejects.toMatchObject({ code: "CURSOR_INVALID" });
  });

  it("随机串游标 → CURSOR_INVALID（不静默回退首屏）", async () => {
    const { db } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    for (const cursor of ["not-a-cursor", "|f-1", "bad-date|f-1"]) {
      await expect(store.listByUser("u-1", cursor, 20)).rejects.toMatchObject({
        code: "CURSOR_INVALID",
      });
    }
  });

  it("合法加密游标：查询条件带上 keyset 谓词", async () => {
    const { db, calls } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    const cursor = encodeCursor({ v: 1, at: "2026-01-02T00:00:00.000Z", id: "f-1" });
    const page = await store.listByUser("u-1", cursor, 20);
    expect(page.items).toHaveLength(1);
    expect(calls[0]!.where).toBeDefined();
  });
});

// ─── runInQuotaLock ──────────────────────────────────────

describe("createDrizzleRuleDataStore.runInQuotaLock", () => {
  it("事务内先锁 users 行再计数，回调结果透传", async () => {
    const { db, calls } = makeDb((call) => (call.from === users ? [{}] : [{ n: 4 }]));
    const store = createDrizzleRuleDataStore(db);
    const result = await store.runInQuotaLock("u-1", async (count) => {
      expect(count).toBe(4);
      return `ok-${count}`;
    });
    expect(result).toBe("ok-4");
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ from: users, lock: "update", limit: 1 });
    expect(calls[1]).toMatchObject({ from: ruleFiles });
  });

  it("计数空行回退 0", async () => {
    const { db } = makeDb((call) => (call.from === users ? [{}] : []));
    const store = createDrizzleRuleDataStore(db);
    await expect(store.runInQuotaLock("u-1", async (count) => count)).resolves.toBe(0);
  });
});

// ─── insert / remove ─────────────────────────────────────

describe("createDrizzleRuleDataStore.insert / remove", () => {
  it("insert：全字段写入", async () => {
    const row = dbRow();
    const { db, calls } = makeDb(() => []);
    const store = createDrizzleRuleDataStore(db);
    await store.insert(row);
    expect(calls[0]!.op).toBe("insert");
    expect(calls[0]!.from).toBe(ruleFiles);
    expect(calls[0]!.values).toEqual({
      id: row.id,
      userId: row.userId,
      name: row.name,
      objectKey: row.objectKey,
      version: row.version,
      sizeBytes: row.sizeBytes,
      lineCount: row.lineCount,
      sha256: row.sha256,
      lastDeviceId: row.lastDeviceId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  });

  it("remove：delete + where", async () => {
    const { db, calls } = makeDb(() => []);
    const store = createDrizzleRuleDataStore(db);
    await store.remove("f-1");
    expect(calls[0]).toMatchObject({ op: "delete", from: ruleFiles });
    expect(calls[0]!.where).toBeDefined();
  });
});

// ─── adminStats / adminList ──────────────────────────────

describe("createDrizzleRuleDataStore.adminStats", () => {
  it("bigint 字符串 → Number 转换", async () => {
    const { db, calls } = makeDb(() => [{ files: 5, users: 3, totalBytes: "1234" }]);
    const store = createDrizzleRuleDataStore(db);
    await expect(store.adminStats()).resolves.toEqual({
      files: 5,
      users: 3,
      totalBytes: 1234,
    });
    expect(calls[0]!.from).toBe(ruleFiles);
  });

  it("空行 → 全 0", async () => {
    const { db } = makeDb(() => []);
    const store = createDrizzleRuleDataStore(db);
    await expect(store.adminStats()).resolves.toEqual({
      files: 0,
      users: 0,
      totalBytes: 0,
    });
  });
});

describe("createDrizzleRuleDataStore.adminList", () => {
  it("join users：objectKey 剥离 + userEmail 附加 + 分页 cursor", async () => {
    const rows = [
      { file: dbRow({ id: "f-1", name: "a.jsonl" }), userEmail: "a@x.c" },
      { file: dbRow({ id: "f-2", name: "b.jsonl" }), userEmail: "b@x.c" },
      { file: dbRow({ id: "f-3", name: "c.jsonl" }), userEmail: null },
    ];
    const { db, calls } = makeDb(() => rows);
    const store = createDrizzleRuleDataStore(db);
    const page = await store.adminList({ cursor: null, limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toEqual({
      id: "f-1",
      userId: "u-1",
      name: "a.jsonl",
      version: 1,
      sizeBytes: 10,
      lineCount: 1,
      sha256: "a".repeat(64),
      lastDeviceId: "dev-1",
      createdAtIso: "2026-01-01T00:00:00.000Z",
      updatedAtIso: "2026-01-02T00:00:00.000Z",
      userEmail: "a@x.c",
    });
    expect(decodeCursor(page.nextCursor!)).toMatchObject({
      v: 1,
      at: "2026-01-02T00:00:00.000Z",
      id: "f-2",
    });
    expect(calls[0]).toMatchObject({ from: ruleFiles, join: users, limit: 3 });
  });

  it("无更多 → nextCursor null；userEmail 缺失 → null", async () => {
    const { db } = makeDb(() => [{ file: dbRow({ id: "f-1" }), userEmail: null }]);
    const store = createDrizzleRuleDataStore(db);
    const page = await store.adminList({ cursor: null, limit: 20 });
    expect(page.items[0]!.userEmail).toBeNull();
    expect(page.nextCursor).toBeNull();
  });

  it("userId 过滤 + 合法/非法 cursor 组合", async () => {
    const { db, calls } = makeDb(() => [{ file: dbRow(), userEmail: "a@x.c" }]);
    const store = createDrizzleRuleDataStore(db);
    for (const cursor of [null, encodeCursor({ v: 1, at: "2026-01-02T00:00:00.000Z", id: "f-1" })]) {
      const page = await store.adminList({ userId: "u-1", cursor, limit: 20 });
      expect(page.items).toHaveLength(1);
      expect(calls.at(-1)!.where).toBeDefined();
    }
    await expect(
      store.adminList({ userId: "u-1", cursor: "2026-01-02T00:00:00.000Z|f-1", limit: 20 }),
    ).rejects.toMatchObject({ code: "CURSOR_INVALID" });
    // 无 userId + 无 cursor：where undefined
    await store.adminList({ cursor: null, limit: 20 });
    expect(calls.at(-1)!.where).toBeUndefined();
  });
});

// ─── runInQuotaLock：事务内 ops（配额锁回调可用的操作） ───

describe("createDrizzleRuleDataStore.runInQuotaLock（ops）", () => {
  it("回调内 findByName：命中 → 领域行（走同一事务链）", async () => {
    const { db, calls } = makeDb((call) => {
      if (call.from === users) return [{}];
      if (call.limit === 1) return [dbRow({ id: "f-ops" })];
      return [{ n: 2 }];
    });
    const store = createDrizzleRuleDataStore(db);
    const row = await store.runInQuotaLock("u-2", async (count, ops) => {
      expect(count).toBe(2);
      return ops.findByName("rules.jsonl");
    });
    expect(row).not.toBeNull();
    expect(row!.id).toBe("f-ops");
    expect(row!.createdAt).toBeInstanceOf(Date);
    expect(calls.at(-1)).toMatchObject({ from: ruleFiles, limit: 1 });
  });

  it("回调内 findByName 未命中 → null；insert 走同一 tx", async () => {
    const { db, calls } = makeDb((call) => {
      if (call.from === users) return [{}];
      if (call.op === "insert" || call.limit === 1) return [];
      return [{ n: 0 }];
    });
    const store = createDrizzleRuleDataStore(db);
    const row = await store.runInQuotaLock("u-3", async (_count, ops) => {
      const found = await ops.findByName("nope.jsonl");
      await ops.insert(dbRow({ id: "f-new" }));
      return found;
    });
    expect(row).toBeNull();
    expect(calls.at(-1)).toMatchObject({ op: "insert", from: ruleFiles });
  });
});

// ─── listByUser：游标载荷校验 / 非 CursorError 透传 ───────

describe("createDrizzleRuleDataStore.listByUser（游标边界）", () => {
  it("解密成功但载荷非法（非法日期/空 id/非字符串 at）→ CURSOR_INVALID", async () => {
    const { db } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    const cursors = [
      encodeCursor({ v: 1, at: "not-a-date", id: "f-1" }),
      encodeCursor({ v: 1, at: "2026-01-02T00:00:00.000Z", id: "" }),
      encodeCursor({ v: 1, at: 42 as unknown as string, id: "f-1" }),
    ];
    for (const cursor of cursors) {
      await expect(store.listByUser("u-1", cursor, 20)).rejects.toMatchObject({
        code: "CURSOR_INVALID",
      });
    }
  });

  it("主密钥缺失（非 CursorError）→ 原样透传，不误判为 CURSOR_INVALID", async () => {
    const { db, calls } = makeDb(() => [dbRow()]);
    const store = createDrizzleRuleDataStore(db);
    const saved = process.env.CURSOR_SECRET;
    delete process.env.CURSOR_SECRET;
    try {
      const error = await store.listByUser("u-1", "any-cursor", 20).catch((err: unknown) => err);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(RuleDataError);
      expect((error as Error).message).toContain("CURSOR_SECRET");
      expect(calls).toHaveLength(0);
    } finally {
      if (saved === undefined) delete process.env.CURSOR_SECRET;
      else process.env.CURSOR_SECRET = saved;
    }
  });
});
