import type { SQL } from "drizzle-orm";

/**
 * `src/data/policies-admin.ts` 单元测试（A14 防护配置详情）。
 *
 * 覆盖：详情映射（含 `json_agg` 两种返回形态）、条目 keyset 游标、网络策略缺失、
 * 回执列表、归档幂等判定。SQL 文本不复述——真实库烟测覆盖。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { PgDialect } from "drizzle-orm/pg-core";

import { encodeCursor, resetCursorCodec } from "@/lib/cursor";

import {
  deactivateAdminPolicy,
  getAdminNetworkPolicy,
  getAdminPolicy,
  listAdminPolicyEntries,
  listAdminPolicyReceipts,
  parseAdminEntryCursor,
  type AdminApplyReceiptRow,
  type AdminNetworkPolicy,
  type AdminPolicyDetail,
  type AdminPolicyEntryRow,
  type PoliciesAdminQueryClient,
} from "./policies-admin";

/** 测试密钥（≥32 字符；生产由 `CURSOR_SECRET` 注入） */
const SECRET = "cursor-test-secret-".padEnd(40, "0");

/**
 * 造一个返回固定行的客户端。
 *
 * @param rows - 每次调用返回的行
 * @returns 客户端与调用次数
 */
function fakeClient(rows: unknown[]): PoliciesAdminQueryClient & { calls: number } {
  const client = {
    calls: 0,
    execute: () => {
      client.calls += 1;

      return Promise.resolve(rows);
    },
  };

  return client;
}

/** 记录 SQL 文本与绑定参数的客户端（用于断言筛选条件真的进了 WHERE） */
function sqlClient(rows: unknown[] = []) {
  const queries: { text: string; params: unknown[] }[] = [];
  const dialect = new PgDialect();
  const client: PoliciesAdminQueryClient = {
    execute: (query) => {
      const rendered = dialect.sqlToQuery(query as SQL);
      queries.push({ text: rendered.sql, params: rendered.params });
      return Promise.resolve(rows);
    },
  };
  return { client, queries };
}

/** 构造策略详情行（`devices` 由调用方给形态） */
function detailRow(devices: unknown = []): AdminPolicyDetail & { devices: unknown } {
  return {
    policyId: "pol_01",
    accountId: "acc_01",
    accountDisplayName: "Alice 王",
    accountEmailMasked: "a***@example.com",
    name: "Alice 的主策略集",
    status: "active",
    policyRevision: 7,
    entriesRevision: 5,
    networkPolicyRevision: 2,
    mergeSpecVersion: "1",
    createdAt: new Date("2026-11-01T00:00:00Z"),
    updatedAt: new Date("2026-11-21T02:00:00Z"),
    activeEntryCount: 4,
    deletedEntryCount: 2,
    blacklistCount: 3,
    whitelistCount: 1,
    sourceEntryCount: 2,
    deviceCount: 3,
    devices,
  };
}

/** 构造条目行 */
function entryRow(overrides: Partial<AdminPolicyEntryRow> = {}): AdminPolicyEntryRow {
  return {
    entryId: "rle_01",
    kind: "blacklist",
    entryType: "domain",
    pattern: "ads.example.com",
    rawPattern: "ADS.example.com",
    origin: "user",
    sourceId: null,
    note: null,
    category: null,
    enabled: true,
    deletedAt: null,
    updatedAt: new Date("2026-11-21T02:00:00Z"),
    ...overrides,
  };
}

describe("getAdminPolicy", () => {
  it("映射详情并把设备数组归一化为 ISO 串", async () => {
    const client = fakeClient([
      detailRow([
        {
          deviceId: "dev_01",
          name: "MacBook",
          role: "master",
          status: "active",
          lastSeenAt: "2026-11-21T01:00:00Z",
        },
      ]),
    ]);
    const detail = await getAdminPolicy("pol_01", client);

    expect(detail?.policyId).toBe("pol_01");
    expect(detail?.activeEntryCount).toBe(4);
    expect(detail?.devices).toHaveLength(1);
    expect(detail?.devices[0]?.lastSeenAt).toBe("2026-11-21T01:00:00.000Z");
  });

  it("驱动把 json_agg 返回为字符串时仍可解析", async () => {
    const client = fakeClient([
      detailRow('[{"deviceId":"dev_02","name":"PC","role":"member","status":"suspended","lastSeenAt":null}]'),
    ]);
    const detail = await getAdminPolicy("pol_01", client);

    expect(detail?.devices[0]?.deviceId).toBe("dev_02");
    expect(detail?.devices[0]?.lastSeenAt).toBeNull();
  });

  it("不存在时返回 null", async () => {
    const detail = await getAdminPolicy("pol_missing", fakeClient([]));

    expect(detail).toBeNull();
  });
});

describe("listAdminPolicyEntries", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("映射条目并生成可解析游标", async () => {
    const client = fakeClient([entryRow(), entryRow({ entryId: "rle_02" })]);
    const result = await listAdminPolicyEntries({ policyId: "pol_01", limit: 1, client });

    expect(result.items.map((item) => item.entryId)).toEqual(["rle_01"]);
    const parsed = parseAdminEntryCursor(result.nextCursor ?? "");
    expect(parsed?.entryId).toBe("rle_01");
    expect(parsed?.updatedAt).toBe("2026-11-21T02:00:00.000Z");
  });

  it("空结果不生成游标", async () => {
    const result = await listAdminPolicyEntries({
      policyId: "pol_01",
      limit: 20,
      client: fakeClient([]),
    });

    expect(result.items).toEqual([]);
    expect(result.nextCursor).toBeNull();
  });

  it("含墓碑时上限压到 20", async () => {
    const client = fakeClient([entryRow({ deletedAt: new Date("2026-11-20T00:00:00Z") })]);
    const result = await listAdminPolicyEntries({
      policyId: "pol_01",
      includeDeleted: true,
      limit: 50,
      client,
    });

    expect(result.items).toHaveLength(1);
    expect(result.nextCursor).toBeNull();
  });

  it("含墓碑时超过 20 行仍只取 20 行", async () => {
    const rows = Array.from({ length: 21 }, (_, index) =>
      entryRow({ entryId: `rle_${index.toString().padStart(2, "0")}` }),
    );
    const result = await listAdminPolicyEntries({
      policyId: "pol_01",
      includeDeleted: true,
      limit: 50,
      client: fakeClient(rows),
    });

    expect(result.items).toHaveLength(20);
    expect(result.nextCursor).not.toBeNull();
  });

  it("q 转义 ILIKE 通配符并同时匹配 pattern 与 raw_pattern", async () => {
    const { client, queries } = sqlClient();
    await listAdminPolicyEntries({ policyId: "pol_01", q: "100%_off", limit: 20, client });

    const query = queries[0];
    expect(query?.text).toContain("en.pattern ILIKE");
    expect(query?.text).toContain("en.raw_pattern ILIKE");
    expect(query?.params.filter((value) => value === "%100\\%\\_off%")).toHaveLength(2);
  });

  it("entryType/origin/enabled 各自进入 WHERE 并绑定参数", async () => {
    const { client, queries } = sqlClient();
    await listAdminPolicyEntries({
      policyId: "pol_01",
      entryType: "regex",
      origin: "source",
      enabled: false,
      limit: 20,
      client,
    });

    const query = queries[0];
    expect(query?.text).toMatch(/en\.entry_type = \$\d+/);
    expect(query?.text).toMatch(/en\.origin = \$\d+/);
    expect(query?.text).toMatch(/en\.enabled = \$\d+/);
    expect(query?.params).toContain("regex");
    expect(query?.params).toContain("source");
    expect(query?.params).toContain(false);
  });

  it("未传筛选时不生成筛选条件", async () => {
    const { client, queries } = sqlClient();
    await listAdminPolicyEntries({ policyId: "pol_01", limit: 20, client });

    const query = queries[0];
    expect(query?.text).not.toContain("ILIKE");
    expect(query?.text).not.toContain("en.entry_type =");
    expect(query?.params).toEqual(["pol_01", 21]);
  });

  it("筛选与游标共存：游标条件追加在筛选之后", async () => {
    const { client, queries } = sqlClient();
    await listAdminPolicyEntries({
      policyId: "pol_01",
      q: "ads",
      entryType: "domain",
      origin: "user",
      enabled: true,
      cursor: { updatedAt: "2026-11-21T02:00:00.000Z", entryId: "rle_01" },
      limit: 20,
      client,
    });

    const query = queries[0];
    expect(query?.text).toContain("en.pattern ILIKE");
    expect(query?.text).toContain("en.updated_at <");
    expect(query?.params).toContain("%ads%");
    expect(query?.params).toContain("2026-11-21T02:00:00.000Z");
    expect(query?.params).toContain("rle_01");
  });
});

describe("parseAdminEntryCursor", () => {
  beforeEach(() => {
    process.env.CURSOR_SECRET = SECRET;
    resetCursorCodec();
  });

  it("接受合法游标", () => {
    const token = encodeCursor({
      v: 1,
      updatedAt: "2026-11-21T02:00:00.000Z",
      entryId: "rle_01",
    });

    expect(parseAdminEntryCursor(token)?.entryId).toBe("rle_01");
  });

  it("版本不符或字段缺失返回 null", () => {
    expect(parseAdminEntryCursor("garbage")).toBeNull();
    expect(
      parseAdminEntryCursor(encodeCursor({ v: 3, updatedAt: "2026-11-21T02:00:00.000Z", entryId: "rle_01" })),
    ).toBeNull();
    expect(parseAdminEntryCursor(encodeCursor({ v: 1, entryId: "rle_01" }))).toBeNull();
  });
});

describe("getAdminNetworkPolicy", () => {
  it("返回网络策略", async () => {
    const policy: AdminNetworkPolicy = {
      resolutionMode: "auto",
      dnsMode: "auto",
      upstreams: [{ url: "https://dns.example/dns-query", protocol: "doh", source: "user" }],
      upstreamMode: "auto",
      timeoutMs: 5000,
      bootstrapDns: null,
      fallbackUpstreams: [],
      cacheEnabled: true,
      cacheSizeMb: 64,
      cacheOptimistic: false,
      cacheMinTtl: 60,
      cacheMaxTtl: 3600,
      blockMode: "nxdomain",
      blockCustomIps: [],
      blockedTtlSeconds: 60,
      blockAaaa: true,
      updatedAt: new Date("2026-11-21T02:00:00Z"),
      updatedByDeviceId: "dev_01",
    };
    const result = await getAdminNetworkPolicy("pol_01", fakeClient([policy]));

    expect(result?.blockMode).toBe("nxdomain");
    expect(result?.updatedByDeviceId).toBe("dev_01");
  });

  it("无网络策略时返回 null", async () => {
    expect(await getAdminNetworkPolicy("pol_01", fakeClient([]))).toBeNull();
  });
});

describe("listAdminPolicyReceipts", () => {
  it("映射回执行", async () => {
    const receipt: AdminApplyReceiptRow = {
      deviceId: "dev_01",
      deviceName: "MacBook",
      deviceStatus: "active",
      revision: 7,
      result: "applied",
      errorCode: null,
      appliedAt: new Date("2026-11-21T02:00:00Z"),
      durationMs: 120,
      conflictCount: 0,
    };
    const result = await listAdminPolicyReceipts({
      policyId: "pol_01",
      limit: 10,
      client: fakeClient([receipt]),
    });

    expect(result).toHaveLength(1);
    expect(result[0]?.result).toBe("applied");
  });
});

describe("deactivateAdminPolicy", () => {
  it("实际归档时 archived 为 true", async () => {
    const result = await deactivateAdminPolicy({
      policyId: "pol_01",
      now: new Date("2026-11-21T03:00:00Z"),
      client: fakeClient([{ policy_id: "pol_01" }]),
    });

    expect(result.archived).toBe(true);
  });

  it("已归档时 archived 为 false（幂等）", async () => {
    const result = await deactivateAdminPolicy({
      policyId: "pol_01",
      now: new Date("2026-11-21T03:00:00Z"),
      client: fakeClient([]),
    });

    expect(result.archived).toBe(false);
  });
});
