/**
 * 策略快照稳定投影单测（P2-05/P2-07 共用件）。
 *
 * 钉住两条不变式：
 * - `ETag` 只由完整策略对象投影决定，与 `include` 分段无关（否则 API-69 的 `etag` 校验失效）；
 * - 条目版本变化必须换 `ETag`，而 `policyRevision` 不变（C-23）。
 */
import { describe, expect, it } from "bun:test";

import type { PolicySnapshotRecord } from "@/data/policy-snapshot";
import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";

import { resolveSnapshotState } from "./snapshot-state";

/** 读模型替身 */
function snapshot(overrides: Partial<PolicySnapshotRecord> = {}): PolicySnapshotRecord {
  return {
    policyId: "pp_01",
    accountId: "acc_01",
    status: "active",
    policyRevision: 5,
    entriesRevision: 12,
    mergeSpecVersion: "1",
    entriesCount: 37,
    networkPolicy: { ...NETWORK_POLICY_DEFAULTS },
    selection: [],
    ...overrides,
  };
}

describe("resolveSnapshotState（P2-05）", () => {
  it("system 模式上游恒空，encrypted 模式原样保留", () => {
    const system = resolveSnapshotState(snapshot());
    expect(system.resolver.resolutionMode).toBe("system");
    expect(system.resolver.upstreams).toEqual([]);

    const encrypted = resolveSnapshotState(
      snapshot({
        networkPolicy: {
          ...NETWORK_POLICY_DEFAULTS,
          resolutionMode: "encrypted",
          dnsMode: "doh",
          upstreams: [{ url: "https://dns.example/dns-query", protocol: "doh", source: "manual" }],
        },
      }),
    );
    expect(encrypted.resolver.upstreams).toHaveLength(1);
  });

  it("高级设置与解析器设置互斥切分（缓存字段不进 networkPolicy）", () => {
    const state = resolveSnapshotState(snapshot());
    expect(state.advancedSettings).toHaveProperty("cacheSizeMb");
    expect(state.resolver).not.toHaveProperty("cacheSizeMb");
    expect(state.resolver).toHaveProperty("upstreams");
    expect(state.advancedSettings).not.toHaveProperty("upstreams");
  });

  it("ETag 为弱校验器且对同输入稳定", () => {
    const first = resolveSnapshotState(snapshot());
    const second = resolveSnapshotState(snapshot());
    expect(first.etag).toBe(second.etag);
    expect(first.etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
  });

  it("条目版本变化换 ETag，策略版本不变（C-23）", () => {
    const base = resolveSnapshotState(snapshot());
    const entriesBumped = resolveSnapshotState(snapshot({ entriesRevision: 13 }));
    const policyBumped = resolveSnapshotState(snapshot({ policyRevision: 6 }));

    expect(entriesBumped.etag).not.toBe(base.etag);
    expect(policyBumped.etag).not.toBe(base.etag);
    expect(policyBumped.etag).not.toBe(entriesBumped.etag);
  });

  it("选择集变化换 ETag（引用即策略对象的一部分）", () => {
    const base = resolveSnapshotState(snapshot());
    const changed = resolveSnapshotState(
      snapshot({
        selection: [
          { sourceId: "sc_01", tier: "t1", path: "/catalog/sc_01.json", sha256: "a", bytes: 1, ruleCount: 1 },
        ],
      }),
    );
    expect(changed.etag).not.toBe(base.etag);
  });
});
