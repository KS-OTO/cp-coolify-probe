import { getTableName } from "drizzle-orm";

/**
 * 网络策略 DAL 单测（P2-04）：懒创建、归档、CAS 冲突与版本递增。
 *
 * 假 `DbClient` 按 `kind:table` 回放结果，断言真实调用顺序与写语义。
 */
import { describe, expect, it, mock } from "bun:test";

import type { DbClient } from "@/data/client";
import type { NetworkPolicyConfig } from "@/data/network-policy";
import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";

mock.module("@/data/client", () => ({
  resolveClient: (client?: DbClient): DbClient => {
    if (client === undefined) throw new Error("测试必须显式传入 DbClient");
    return client;
  },
}));

/** 未传 `client` 时 `saveNetworkPolicy` 走 `db.transaction`；用例注入事务内客户端 */
let transactionClient: DbClient | null = null;

mock.module("@/db", () => ({
  db: {
    transaction: async (run: (tx: DbClient) => Promise<unknown>): Promise<unknown> => {
      if (transactionClient === null) throw new Error("测试未配置事务客户端");
      return run(transactionClient);
    },
  },
}));

interface Op {
  kind: "select" | "insert" | "update";
  table: string;
  values?: Record<string, unknown>;
  set?: Record<string, unknown>;
}

type Handler = (op: Op) => unknown[];

/** 可编程假客户端：按 `kind:table` 分派，未登记返回空数组 */
function fakeDb(handlers: Record<string, Handler>, log: Op[] = []): DbClient {
  class Query {
    private table = "";
    private payload: Partial<Op> = {};

    constructor(private readonly kind: Op["kind"]) {}

    insert = (table: unknown): this => this.attach(table);

    update = (table: unknown): this => this.attach(table);

    from = (table: unknown): this => this.attach(table);

    values(values: Record<string, unknown>): this {
      this.payload.values = values;
      return this;
    }

    set(set: Record<string, unknown>): this {
      this.payload.set = set;
      return this;
    }

    onConflictDoUpdate = (): this => this;

    where = (): this => this;

    limit = (): this => this;

    for = (): this => this;

    returning = (): this => this;

    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then(resolve: (rows: unknown[]) => unknown): void {
      const op: Op = { ...this.payload, kind: this.kind, table: this.table };
      log.push(op);
      const handler = handlers[`${this.kind}:${this.table}`] ?? handlers[this.kind];
      resolve(handler?.(op) ?? []);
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
    execute: async () => [],
  } as unknown as DbClient;
}

/** 取首个返回值 */
function first(rows: unknown[]): Handler {
  return () => rows;
}

const NOW = new Date("2026-11-21T00:00:00.000Z");

/** 可写配置（去掉只读的版本与写入者字段） */
const CONFIG = {
  resolutionMode: NETWORK_POLICY_DEFAULTS.resolutionMode,
  dnsMode: NETWORK_POLICY_DEFAULTS.dnsMode,
  upstreams: NETWORK_POLICY_DEFAULTS.upstreams,
  upstreamMode: NETWORK_POLICY_DEFAULTS.upstreamMode,
  timeoutMs: NETWORK_POLICY_DEFAULTS.timeoutMs,
  bootstrapDns: NETWORK_POLICY_DEFAULTS.bootstrapDns,
  fallbackUpstreams: NETWORK_POLICY_DEFAULTS.fallbackUpstreams,
  cacheEnabled: NETWORK_POLICY_DEFAULTS.cacheEnabled,
  cacheSizeMb: NETWORK_POLICY_DEFAULTS.cacheSizeMb,
  cacheOptimistic: NETWORK_POLICY_DEFAULTS.cacheOptimistic,
  cacheMinTtl: NETWORK_POLICY_DEFAULTS.cacheMinTtl,
  cacheMaxTtl: NETWORK_POLICY_DEFAULTS.cacheMaxTtl,
  blockMode: NETWORK_POLICY_DEFAULTS.blockMode,
  blockCustomIps: NETWORK_POLICY_DEFAULTS.blockCustomIps,
  blockedTtlSeconds: NETWORK_POLICY_DEFAULTS.blockedTtlSeconds,
  blockAaaa: NETWORK_POLICY_DEFAULTS.blockAaaa,
} satisfies NetworkPolicyConfig;

const { NetworkPolicyDomainError, isNetworkPolicyChanged, readNetworkPolicyRow, saveNetworkPolicy } =
  await import("@/data/network-policy");

describe("readNetworkPolicyRow（P2-04）", () => {
  it("无行返回 null（懒创建由 handler 回默认值）", async () => {
    const client = fakeDb({ "select:network_policies": first([]) });
    expect(await readNetworkPolicyRow("pp_1", client)).toBeNull();
  });

  it("库内未知枚举值回落默认，数组原样透出", async () => {
    const client = fakeDb({
      "select:network_policies": first([
        {
          policyId: "pp_1",
          resolutionMode: "weird",
          dnsMode: "quic",
          upstreams: [{ url: "https://dns.example/dns-query", protocol: "doh", source: "custom" }],
          upstreamMode: "random",
          timeoutMs: 5000,
          bootstrapDns: [],
          fallbackUpstreams: [],
          cacheEnabled: true,
          cacheSizeMb: 16,
          cacheOptimistic: false,
          cacheMinTtl: 0,
          cacheMaxTtl: 86400,
          blockMode: "weird",
          blockCustomIps: [],
          blockedTtlSeconds: 0,
          blockAaaa: false,
          updatedAt: NOW,
          updatedByDeviceId: "dev_1",
        },
      ]),
    });
    const row = await readNetworkPolicyRow("pp_1", client);
    expect(row?.resolutionMode).toBe("system");
    expect(row?.dnsMode).toBeNull();
    expect(row?.upstreamMode).toBe("load_balance");
    expect(row?.blockMode).toBe("nxdomain");
    expect(row?.updatedByDeviceId).toBe("dev_1");
  });
});

describe("saveNetworkPolicy（P2-04）", () => {
  it("方案不存在 → POLICY_NOT_FOUND", async () => {
    const client = fakeDb({ "select:rule_sets": first([]) });
    const error = await saveNetworkPolicy({
      policyId: "pp_1",
      config: CONFIG,
      deviceId: null,
      expectedRevision: 1,
      now: NOW,
      client,
    }).catch((caught: unknown) => caught as NetworkPolicyDomainError);
    expect(error).toBeInstanceOf(NetworkPolicyDomainError);
    expect((error as NetworkPolicyDomainError).code).toBe("POLICY_NOT_FOUND");
  });

  it("归档方案 → ARCHIVED", async () => {
    const client = fakeDb({ "select:rule_sets": first([{ revision: 2, status: "archived" }]) });
    const error = await saveNetworkPolicy({
      policyId: "pp_1",
      config: CONFIG,
      deviceId: null,
      expectedRevision: 2,
      now: NOW,
      client,
    }).catch((caught: unknown) => caught as NetworkPolicyDomainError);
    expect((error as NetworkPolicyDomainError).code).toBe("ARCHIVED");
  });

  it("版本不符 → REVISION_CONFLICT 并带 currentRevision", async () => {
    const client = fakeDb({ "select:rule_sets": first([{ revision: 7, status: "active" }]) });
    const error = await saveNetworkPolicy({
      policyId: "pp_1",
      config: CONFIG,
      deviceId: null,
      expectedRevision: 3,
      now: NOW,
      client,
    }).catch((caught: unknown) => caught as NetworkPolicyDomainError);
    expect((error as NetworkPolicyDomainError).code).toBe("REVISION_CONFLICT");
    expect((error as NetworkPolicyDomainError).currentRevision).toBe(7);
  });

  it("无实际变化 → 不写库、不递增", async () => {
    const log: Op[] = [];
    const client = fakeDb(
      {
        "select:rule_sets": first([{ revision: 4, status: "active" }]),
        "select:network_policies": first([{ ...CONFIG, policyId: "pp_1", updatedAt: NOW, updatedByDeviceId: null }]),
      },
      log,
    );
    const result = await saveNetworkPolicy({
      policyId: "pp_1",
      config: CONFIG,
      deviceId: "dev_1",
      expectedRevision: 4,
      now: NOW,
      client,
    });
    expect(result.changed).toBe(false);
    expect(result.revision).toBe(4);
    expect(log.some((op) => op.kind !== "select")).toBe(false);
  });

  it("有变化 → upsert 配置并以行锁返回值递增版本", async () => {
    const log: Op[] = [];
    const client = fakeDb(
      {
        "select:rule_sets": first([{ revision: 4, status: "active" }]),
        "select:network_policies": first([]),
        "insert:network_policies": first([]),
        "update:rule_sets": first([{ policyRevision: 5 }]),
      },
      log,
    );
    const result = await saveNetworkPolicy({
      policyId: "pp_1",
      config: {
        ...CONFIG,
        resolutionMode: "encrypted",
        dnsMode: "doh",
        upstreams: [{ url: "https://dns.example/dns-query", protocol: "doh", source: "custom" }],
      },
      deviceId: "dev_1",
      expectedRevision: 4,
      now: NOW,
      client,
    });
    expect(result.changed).toBe(true);
    expect(result.revision).toBe(5);
    expect(result.policy.updatedByDeviceId).toBe("dev_1");
    expect(result.policy.updatedAt).toBe(NOW.toISOString());
    const insert = log.find((op) => op.kind === "insert");
    expect(insert?.values?.["policyId"]).toBe("pp_1");
    expect(insert?.values?.["resolutionMode"]).toBe("encrypted");
  });

  it("更新未返回行 → 回落到 闸门版本 + 1", async () => {
    const client = fakeDb({
      "select:rule_sets": first([{ revision: 9, status: "active" }]),
      "select:network_policies": first([]),
      "insert:network_policies": first([]),
      "update:rule_sets": first([]),
    });
    const result = await saveNetworkPolicy({
      policyId: "pp_1",
      config: { ...CONFIG, timeoutMs: 6000 },
      deviceId: null,
      expectedRevision: 9,
      now: NOW,
      client,
    });
    expect(result.revision).toBe(10);
  });

  it("未传客户端 → 开事务并在该事务内完成 CAS 写入", async () => {
    const log: Op[] = [];
    transactionClient = fakeDb(
      {
        "select:rule_sets": first([{ revision: 4, status: "active" }]),
        "select:network_policies": first([{ ...CONFIG, policyId: "pp_1", updatedAt: NOW, updatedByDeviceId: null }]),
        "insert:network_policies": first([]),
        "update:rule_sets": first([{ policyRevision: 5 }]),
      },
      log,
    );
    try {
      const result = await saveNetworkPolicy({
        policyId: "pp_1",
        config: { ...CONFIG, timeoutMs: 6000 },
        deviceId: "dev_1",
        expectedRevision: 4,
        now: NOW,
      });
      expect(result.changed).toBe(true);
      expect(result.revision).toBe(5);
      expect(result.policy.timeoutMs).toBe(6000);
      // 同一事务客户端承接全部读写：insert 与 version bump 都在 log 中
      expect(log.map((op) => `${op.kind}:${op.table}`)).toEqual([
        "select:rule_sets",
        "select:network_policies",
        "insert:network_policies",
        "update:rule_sets",
      ]);
    } finally {
      transactionClient = null;
    }
  });
});

describe("isNetworkPolicyChanged（P2-04）", () => {
  it("同值判否、数组内容参与比较", () => {
    expect(isNetworkPolicyChanged(CONFIG, { ...CONFIG })).toBe(false);
    expect(
      isNetworkPolicyChanged(CONFIG, {
        ...CONFIG,
        upstreams: [{ url: "https://dns.example/dns-query", protocol: "doh", source: "custom" }],
      }),
    ).toBe(true);
    expect(isNetworkPolicyChanged(CONFIG, { ...CONFIG, cacheEnabled: false })).toBe(true);
  });
});
