/**
 * 条目 DAL 单测（P2-02）：额度统计、墓碑复用、乐观锁与软删。
 *
 * 守卫（`entry-guards.ts`）与真实 DAL 一起跑，假 `DbClient` 只负责按
 * `kind:table` 回放结果，因此断言的仍是真实调用顺序与语义。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DbClient } from "@/data/client";

import { createFakeDb, type FakeDbHandler as Handler } from "./test-utils";

let current: DbClient | undefined;

mock.module("@/data/client", () => ({
  resolveClient: (client?: DbClient): DbClient => client ?? (current as DbClient),
}));

/** 迭代器：同表多次查询按序返回脚本值 */
function sequence(...items: unknown[]): Handler {
  let index = 0;
  return () => {
    const value = items[Math.min(index, items.length - 1)];
    index += 1;
    return (Array.isArray(value) ? value : []) as unknown[];
  };
}

/** 行夹具 */
function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    entryId: "rle_00000000000000000000000001",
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

const NOW = new Date("2026-11-21T00:00:00.000Z");
const ACTIVE_POLICY: Handler = () => [{ accountId: "acc_1", status: "active" }];

const { createEntry, deleteEntry, countQuotaUsage, listEntries, readEntry, updateEntry } = await import("./entries");

/** 取领域错误码 */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "none";
  } catch (error) {
    return error instanceof Error && "code" in error ? String(error.code) : "other";
  }
}

beforeEach(() => {
  current = undefined;
});

describe("countQuotaUsage", () => {
  it("按类别聚合，缺类补零", async () => {
    current = createFakeDb({
      "select:rule_entries": () => [
        { kind: "blacklist", total: 2 },
        { kind: "whitelist", total: 1 },
      ],
    });
    await expect(countQuotaUsage("acc_1")).resolves.toEqual({
      blacklist: 2,
      whitelist: 1,
      total: 3,
    });
  });

  it("无条目时全零", async () => {
    current = createFakeDb({});
    await expect(countQuotaUsage("acc_1")).resolves.toEqual({
      blacklist: 0,
      whitelist: 0,
      total: 0,
    });
  });
});

describe("readEntry", () => {
  it("命中返回读模型，缺失返回 null", async () => {
    current = createFakeDb({ "select:rule_entries": sequence([row()]) });
    await expect(readEntry("rle_00000000000000000000000001")).resolves.toMatchObject({
      entryId: "rle_00000000000000000000000001",
      kind: "blacklist",
      updatedAt: new Date("2026-11-01T00:00:00.000Z"),
    });
    current = createFakeDb({});
    await expect(readEntry("missing")).resolves.toBeNull();
  });
});

describe("createEntry", () => {
  const base = {
    policyId: "pp_1",
    accountId: "acc_1",
    kind: "blacklist" as const,
    entryType: "domain" as const,
    pattern: "ads.example.com",
    rawPattern: "ADS.Example.com",
    note: null,
    category: null,
    now: NOW,
  };

  it("全新条目：插入新行并推进 entries_revision", async () => {
    const updates: Record<string, unknown>[] = [];
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([], [], []),
      "insert:rule_entries": () => [row({ rawPattern: "ADS.Example.com", createdAt: NOW, updatedAt: NOW })],
      "update:rule_sets": () => {
        updates.push({ touched: true });
        return [];
      },
    });
    const result = await createEntry({ ...base, client });
    expect(result.reusedTombstone).toBe(false);
    expect(result.record.entryId).toBe("rle_00000000000000000000000001");
    expect(result.record.pattern).toBe("ads.example.com");
    expect(updates).toHaveLength(1);
  });

  it("墓碑 90 天内重建：复用原行（entryId 不变）", async () => {
    const tombstone = row({ deletedAt: new Date(NOW.getTime() - 1000) });
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([], [], [tombstone]),
      "update:rule_entries": () => [{ ...tombstone, deletedAt: null, rawPattern: "ADS.Example.com" }],
      "update:rule_sets": () => [],
    });
    const result = await createEntry({ ...base, client });
    expect(result.reusedTombstone).toBe(true);
    expect(result.record.entryId).toBe(tombstone.entryId as string);
    expect(result.record.rawPattern).toBe("ADS.Example.com");
  });

  it("同表重复 → DUPLICATE", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([{ entryId: "rle_1" }]),
    });
    expect(await codeOf(createEntry({ ...base, client }))).toBe("DUPLICATE");
  });

  it("方案归档 → ARCHIVED", async () => {
    const client = createFakeDb({ "select:rule_sets": () => [{ accountId: "acc_1", status: "archived" }] });
    expect(await codeOf(createEntry({ ...base, client }))).toBe("ARCHIVED");
  });
});

describe("updateEntry", () => {
  const base = {
    entryId: "rle_00000000000000000000000001",
    policyId: "pp_1",
    accountId: "acc_1",
    patch: { note: "备注" },
    now: NOW,
  };

  it("来源条目只读 → SOURCE_READONLY", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([row({ origin: "source", sourceId: "community_1" })]),
    });
    expect(await codeOf(updateEntry({ ...base, client }))).toBe("SOURCE_READONLY");
  });

  it("expectedUpdatedAt 落后 → REVISION_CONFLICT", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([row({ updatedAt: new Date("2026-11-20T00:00:00.000Z") })]),
    });
    const input = { ...base, expectedUpdatedAt: new Date("2026-11-19T00:00:00.000Z"), client };
    expect(await codeOf(updateEntry(input))).toBe("REVISION_CONFLICT");
  });

  it("条目不存在 → NOT_FOUND", async () => {
    const client = createFakeDb({ "select:rule_sets": ACTIVE_POLICY });
    expect(await codeOf(updateEntry({ ...base, client }))).toBe("NOT_FOUND");
  });

  it("仅改 note：更新行并推进版本", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([row()]),
      "update:rule_entries": () => [row({ note: "备注", updatedAt: NOW })],
      "update:rule_sets": () => [],
    });
    await expect(updateEntry({ ...base, client })).resolves.toMatchObject({
      note: "备注",
      updatedAt: NOW,
    });
  });

  it("改 pattern 时先查重再查互斥", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence(
        [row()],
        [{ entryId: "rle_2" }], // 同表重复命中
        // 冲突查询不会再发生
      ),
      "update:rule_entries": () => [row({ pattern: "track.example.com" })],
      "update:rule_sets": () => [],
    });
    const input = { ...base, patch: { pattern: "track.example.com" }, client };
    expect(await codeOf(updateEntry(input))).toBe("DUPLICATE");
  });
});

describe("deleteEntry", () => {
  const base = {
    entryId: "rle_00000000000000000000000001",
    policyId: "pp_1",
    accountId: "acc_1",
    now: NOW,
  };

  it("软删并返回 90 天墓碑到期时间", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([row()]),
      "update:rule_entries": () => [],
      "update:rule_sets": () => [],
    });
    const result = await deleteEntry({ ...base, client });
    expect(result.tombstoneUntil.getTime() - NOW.getTime()).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it("条目不存在 → NOT_FOUND", async () => {
    const client = createFakeDb({ "select:rule_sets": ACTIVE_POLICY });
    expect(await codeOf(deleteEntry({ ...base, client }))).toBe("NOT_FOUND");
  });

  it("来源条目 → SOURCE_READONLY", async () => {
    const client = createFakeDb({
      "select:rule_sets": ACTIVE_POLICY,
      "select:rule_entries": sequence([row({ origin: "source" })]),
    });
    expect(await codeOf(deleteEntry({ ...base, client }))).toBe("SOURCE_READONLY");
  });
});

describe("listEntries", () => {
  it("按限制返回读模型", async () => {
    current = createFakeDb({
      "select:rule_entries": () => [row(), row({ entryId: "rle_2", kind: "whitelist" })],
    });
    const items = await listEntries({ policyId: "pp_1", limit: 2 });
    expect(items.map((item) => item.entryId)).toEqual(["rle_00000000000000000000000001", "rle_2"]);
    expect(items[1]?.kind).toBe("whitelist");
  });

  it("空集返回空数组", async () => {
    current = createFakeDb({});
    await expect(listEntries({ policyId: "pp_1", limit: 50 })).resolves.toEqual([]);
  });
});
