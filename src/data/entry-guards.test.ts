import { getTableName } from "drizzle-orm";

/**
 * 条目守卫单测（P2-02）：方案校验、去重、黑白互斥、墓碑复用。
 *
 * 用可编程假 `DbClient` 驱动，避免真实库；断言语义而非 SQL 文本。
 */
import { describe, expect, it } from "bun:test";

import type { DbClient } from "@/data/client";

import {
  assertNoCrossConflict,
  assertNoDuplicate,
  bumpEntriesRevision,
  findActiveEntry,
  findTombstone,
  listConflicts,
  requireActivePolicy,
  reviveTombstone,
  type EntryRow,
} from "./entry-guards";
import { EntryDomainError, TOMBSTONE_TTL_MS } from "./entry-types";

interface Op {
  kind: "select" | "insert" | "update";
  table: string;
  values?: Record<string, unknown>;
  set?: Record<string, unknown>;
}

type Handler = (op: Op) => unknown[];

/** 可编程假客户端：按 `kind:table` 分派，未登记则返回空数组 */
function fakeDb(handlers: Record<string, Handler>): DbClient {
  class Query {
    private table = "";
    private payload: { values?: Record<string, unknown>; set?: Record<string, unknown> } = {};

    constructor(private readonly kind: Op["kind"]) {}

    from = (table: unknown): this => this.attach(table);

    into = (table: unknown): this => this.attach(table);

    update = (table: unknown): this => this.attach(table);

    insert = (table: unknown): this => this.attach(table);

    values(values: Record<string, unknown>): this {
      this.payload.values = values;
      return this;
    }

    set(set: Record<string, unknown>): this {
      this.payload.set = set;
      return this;
    }

    where = (): this => this;

    orderBy = (): this => this;

    limit = (): this => this;

    returning = (): this => this;

    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then(resolve: (rows: unknown[]) => unknown): void {
      const handler = handlers[`${this.kind}:${this.table}`] ?? handlers[this.kind];
      resolve(handler?.({ kind: this.kind, table: this.table, ...this.payload }) ?? []);
    }

    private attach = (table: unknown): this => {
      this.table = getTableName(table as never);
      return this;
    };
  }

  return {
    select: () => new Query("select"),
    insert: (table: unknown) => new Query("insert").insert(table),
    update: (table: unknown) => new Query("update").update(table),
  } as unknown as DbClient;
}

/** 迭代器：依次返回脚本值（用于同表多次查询） */
function sequence(...items: unknown[]): Handler {
  let index = 0;
  return () => {
    const value = items[Math.min(index, items.length - 1)];
    index += 1;
    return arrayOrEmpty(value) as unknown[];
  };
}

/** 归一为数组（`undefined` 视为空结果） */
function arrayOrEmpty(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** 行夹具 */
function row(overrides: Partial<EntryRow> = {}): EntryRow {
  return {
    entryId: "rle_1",
    policyId: "pp_1",
    accountId: "acc_1",
    kind: "blacklist",
    entryType: "domain",
    pattern: "ads.example.com",
    rawPattern: "ads.example.com",
    origin: "user",
    sourceId: null,
    note: null,
    category: null,
    enabled: true,
    deletedAt: null,
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    updatedAt: new Date("2026-11-01T00:00:00.000Z"),
    ...overrides,
  };
}

/** 取领域错误码 */
function codeOf(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => "none",
    (error: unknown) => (error instanceof EntryDomainError ? error.code : "other"),
  );
}

describe("bumpEntriesRevision", () => {
  it("只更新 entries_revision 与 updated_at", async () => {
    const captured: Op[] = [];
    const client = fakeDb({ "update:rule_sets": (op) => (captured.push(op), []) });
    await bumpEntriesRevision("pp_1", new Date("2026-11-21T00:00:00.000Z"), client);
    expect(captured).toHaveLength(1);
    expect(Object.keys(captured[0]?.set ?? {})).toEqual(["entriesRevision", "updatedAt"]);
  });
});

describe("requireActivePolicy", () => {
  it("不存在或跨账号 → POLICY_NOT_FOUND", async () => {
    expect(await codeOf(requireActivePolicy("pp_1", "acc_1", fakeDb({ "select:rule_sets": () => [] })))).toBe(
      "POLICY_NOT_FOUND",
    );
    expect(
      await codeOf(
        requireActivePolicy(
          "pp_1",
          "acc_1",
          fakeDb({ "select:rule_sets": () => [{ accountId: "acc_2", status: "active" }] }),
        ),
      ),
    ).toBe("POLICY_NOT_FOUND");
  });

  it("归档 → ARCHIVED", async () => {
    expect(
      await codeOf(
        requireActivePolicy(
          "pp_1",
          "acc_1",
          fakeDb({ "select:rule_sets": () => [{ accountId: "acc_1", status: "archived" }] }),
        ),
      ),
    ).toBe("ARCHIVED");
  });

  it("归属且 active 时通过", async () => {
    await expect(
      requireActivePolicy(
        "pp_1",
        "acc_1",
        fakeDb({ "select:rule_sets": () => [{ accountId: "acc_1", status: "active" }] }),
      ),
    ).resolves.toBeUndefined();
  });
});

describe("listConflicts / assertNoCrossConflict", () => {
  it("只返回另一类的同值条目", async () => {
    const conflicts = await listConflicts(
      "pp_1",
      "blacklist",
      "a.com",
      fakeDb({ "select:rule_entries": () => [{ entryId: "rle_2", kind: "whitelist", pattern: "a.com" }] }),
    );
    expect(conflicts).toEqual([{ entryId: "rle_2", kind: "whitelist", pattern: "a.com" }]);
  });

  it("存在冲突 → CONFLICT 并携带清单", async () => {
    const client = fakeDb({
      "select:rule_entries": () => [{ entryId: "rle_2", kind: "whitelist", pattern: "a.com" }],
    });
    const error = await assertNoCrossConflict({
      policyId: "pp_1",
      kind: "blacklist",
      pattern: "a.com",
      client,
    }).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(EntryDomainError);
    expect((error as EntryDomainError).code).toBe("CONFLICT");
    expect((error as EntryDomainError).conflicts).toHaveLength(1);
  });

  it("无冲突时通过", async () => {
    await expect(
      assertNoCrossConflict({
        policyId: "pp_1",
        kind: "blacklist",
        pattern: "a.com",
        client: fakeDb({ "select:rule_entries": () => [] }),
      }),
    ).resolves.toBeUndefined();
  });
});

describe("assertNoDuplicate", () => {
  it("同表命中 → DUPLICATE", async () => {
    expect(
      await codeOf(
        assertNoDuplicate({
          policyId: "pp_1",
          kind: "blacklist",
          entryType: "domain",
          pattern: "a.com",
          client: fakeDb({ "select:rule_entries": () => [{ entryId: "rle_1" }] }),
        }),
      ),
    ).toBe("DUPLICATE");
  });

  it("排除自身后无命中时通过（PATCH 场景）", async () => {
    await expect(
      assertNoDuplicate({
        policyId: "pp_1",
        kind: "blacklist",
        entryType: "domain",
        pattern: "a.com",
        excludeEntryId: "rle_1",
        client: fakeDb({ "select:rule_entries": () => [] }),
      }),
    ).resolves.toBeUndefined();
  });
});

describe("findTombstone / reviveTombstone", () => {
  it("无墓碑时返回 undefined", async () => {
    await expect(
      findTombstone({
        policyId: "pp_1",
        kind: "blacklist",
        entryType: "domain",
        pattern: "a.com",
        client: fakeDb({ "select:rule_entries": () => [] }),
      }),
    ).resolves.toBeUndefined();
  });

  it("墓碑 90 天内复用原 entryId（清 deletedAt、不新增额度）", async () => {
    const now = new Date("2026-11-21T00:00:00.000Z");
    const tombstone = row({ deletedAt: new Date(now.getTime() - 1000) });
    const client = fakeDb({
      "update:rule_entries": () => [{ ...tombstone, deletedAt: null, rawPattern: "A.com" }],
    });
    const revived = await reviveTombstone({
      tombstone,
      rawPattern: "A.com",
      note: null,
      category: null,
      now,
      client,
    });
    expect(revived?.entryId).toBe("rle_1");
    expect(revived?.deletedAt).toBeNull();
  });

  it("墓碑超过 90 天 → undefined（由调用方新建行）", async () => {
    const now = new Date("2026-11-21T00:00:00.000Z");
    const tombstone = row({ deletedAt: new Date(now.getTime() - TOMBSTONE_TTL_MS - 1) });
    const revived = await reviveTombstone({
      tombstone,
      rawPattern: "a.com",
      note: null,
      category: null,
      now,
      client: fakeDb({}),
    });
    expect(revived).toBeUndefined();
  });

  it("非墓碑行直接返回 undefined", async () => {
    const revived = await reviveTombstone({
      tombstone: row({ deletedAt: null }),
      rawPattern: "a.com",
      note: null,
      category: null,
      now: new Date(),
      client: fakeDb({}),
    });
    expect(revived).toBeUndefined();
  });
});

describe("findActiveEntry", () => {
  it("返回未删除行，缺失返回 undefined", async () => {
    await expect(findActiveEntry({ entryId: "rle_1", policyId: "pp_1", client: fakeDb({}) })).resolves.toBeUndefined();
    const found = await findActiveEntry({
      entryId: "rle_1",
      policyId: "pp_1",
      client: fakeDb({ "select:rule_entries": sequence([row()]) }),
    });
    expect(found?.entryId).toBe("rle_1");
  });
});
