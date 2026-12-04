import { getTableName } from "drizzle-orm";

/**
 * 策略快照读模型单测（P2-05）：计数、枚举归一与空集边界。
 */
import { describe, expect, it, mock } from "bun:test";

import type { DbClient } from "@/data/client";
import { readPolicySnapshot } from "@/data/policy-snapshot";

// `server-only` 与连接池在单测中不可用，只替换客户端解析
mock.module("@/data/client", () => ({
  resolveClient: (client?: DbClient): DbClient => {
    if (client === undefined) throw new Error("测试必须显式传入 DbClient");
    return client;
  },
}));

// 该模块带 `server-only` 标记，Bun 下需在导入前放行
mock.module("server-only", () => ({}));

interface Op {
  kind: "select" | "insert" | "update";
  table: string;
}

type Handler = (op: Op) => unknown[];

/** 可编程假客户端：按 `kind:table` 分派，未登记返回空数组 */
function fakeDb(handlers: Record<string, Handler>, log: Op[] = []): DbClient {
  class Query {
    private table = "";
    private readonly kind: Op["kind"];

    constructor(kind: Op["kind"]) {
      this.kind = kind;
    }

    from(table: unknown): this {
      this.table = getTableName(table as never);
      return this;
    }

    where(): this {
      return this;
    }

    limit(): this {
      return this;
    }

    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then(resolve: (rows: unknown[]) => unknown): void {
      const op: Op = { kind: this.kind, table: this.table };
      log.push(op);
      const handler = handlers[`${op.kind}:${op.table}`] ?? handlers[op.kind];
      resolve(handler?.(op) ?? []);
    }
  }

  return {
    select: () => new Query("select"),
  } as unknown as DbClient;
}

const POLICY_ROW = {
  policyId: "pp_01",
  accountId: "acc_01",
  status: "active",
  policyRevision: 4,
  entriesRevision: 9,
  mergeSpecVersion: "1",
};

const NETWORK_ROW = {
  policyId: "pp_01",
  resolutionMode: "encrypted",
  dnsMode: "dot",
  upstreams: [{ url: "tls://1.1.1.1", protocol: "dot", source: "manual" }],
  upstreamMode: "parallel",
  timeoutMs: 4500,
  bootstrapDns: ["1.1.1.1"],
  fallbackUpstreams: [],
  cacheEnabled: true,
  cacheSizeMb: 32,
  cacheOptimistic: false,
  cacheMinTtl: 60,
  cacheMaxTtl: 3600,
  blockMode: "zero_ip",
  blockCustomIps: ["10.0.0.1"],
  blockedTtlSeconds: 30,
  blockAaaa: true,
  updatedAt: new Date("2026-11-21T00:00:00.000Z"),
  updatedByDeviceId: "dvc_01",
};

describe("readPolicySnapshot", () => {
  it("方案不存在时返回 null（三表并发读取，单次往返）", async () => {
    const ops: Op[] = [];
    const result = await readPolicySnapshotWith(fakeDb({ "select:rule_sets": () => [] }, ops));

    expect(result).toBeNull();
    // 并发读三表省一次往返；缺失方案属冷路径，多查两表可接受
    expect(ops.map((op) => op.table).toSorted()).toEqual(["network_policies", "rule_entries", "rule_sets"]);
  });

  it("聚合版本、条目计数与网络策略配置", async () => {
    const db = fakeDb({
      "select:rule_sets": () => [POLICY_ROW],
      "select:rule_entries": () => [{ total: 42 }],
      "select:network_policies": () => [NETWORK_ROW],
    });

    const result = await readPolicySnapshotWith(db);

    expect(result).not.toBeNull();
    expect(result?.policyRevision).toBe(4);
    expect(result?.entriesRevision).toBe(9);
    expect(result?.entriesCount).toBe(42);
    expect(result?.networkPolicy).toMatchObject({
      resolutionMode: "encrypted",
      dnsMode: "dot",
      upstreamMode: "parallel",
      blockMode: "zero_ip",
      cacheSizeMb: 32,
    });
    // 只读三列不得进入可写配置
    expect(result?.networkPolicy).not.toHaveProperty("updatedAt");
    expect(result?.networkPolicy).not.toHaveProperty("updatedByDeviceId");
    // 源订阅未落地（P2-03 等 D-10），引用恒空
    expect(result?.selection).toEqual([]);
  });

  it("网络策略无行时为 null，由调用方回落默认值", async () => {
    const db = fakeDb({
      "select:rule_sets": () => [POLICY_ROW],
      "select:rule_entries": () => [{ total: 0 }],
      "select:network_policies": () => [],
    });

    const result = await readPolicySnapshotWith(db);
    expect(result?.networkPolicy).toBeNull();
    expect(result?.entriesCount).toBe(0);
  });

  it("未知枚举回落契约默认（旧数据防御）", async () => {
    const db = fakeDb({
      "select:rule_sets": () => [{ ...POLICY_ROW, status: "weird" }],
      "select:rule_entries": () => [{ total: 1 }],
      "select:network_policies": () => [
        { ...NETWORK_ROW, resolutionMode: "x", dnsMode: "y", upstreamMode: "z", blockMode: "w" },
      ],
    });

    const result = await readPolicySnapshotWith(db);
    expect(result?.status).toBe("active");
    expect(result?.networkPolicy).toMatchObject({
      resolutionMode: "system",
      dnsMode: null,
      upstreamMode: "load_balance",
      blockMode: "nxdomain",
    });
  });
});

/**
 * 以假客户端读取快照。
 *
 * 该模块带 `server-only` 与静态表引用，直接导入即可（无真实连接）。
 *
 * @param db - 假客户端
 * @returns 快照
 */
async function readPolicySnapshotWith(db: DbClient) {
  return readPolicySnapshot("pp_01", db);
}
