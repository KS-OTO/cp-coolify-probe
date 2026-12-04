/**
 * 策略快照纯函数单测（P2-05 / APP API-68）：分段、`ETag` 稳定性与条件比较。
 */
import { describe, expect, it } from "bun:test";

import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";
import {
  SNAPSHOT_INCLUDES,
  buildEtag,
  buildSnapshotStable,
  isSafeSelectionPath,
  matchesIfNoneMatch,
  sectionsForInclude,
  splitNetworkPolicy,
} from "@/lib/contract/policy-snapshot";

const SELECTION = [
  {
    sourceId: "src_hagezi",
    tier: "plus" as const,
    path: "sources/hagezi/light.txt",
    sha256: "0".repeat(64),
    bytes: 1024,
    ruleCount: 100,
  },
];

/** 构造稳定投影输入 */
function stableInput(overrides: Partial<Parameters<typeof buildSnapshotStable>[0]> = {}) {
  return {
    policyRevision: 3,
    entriesRevision: 7,
    mergeSpecVersion: "1",
    minAppVersion: "2.0.0",
    selection: SELECTION,
    networkPolicy: splitNetworkPolicy(NETWORK_POLICY_DEFAULTS).networkPolicy,
    advancedSettings: splitNetworkPolicy(NETWORK_POLICY_DEFAULTS).advancedSettings,
    ...overrides,
  };
}

describe("sectionsForInclude", () => {
  it("both 展开三段，单段只回自身", () => {
    expect(SNAPSHOT_INCLUDES).toEqual(["policy", "advanced", "selection", "both"]);
    expect(sectionsForInclude("both")).toEqual(["policy", "advanced", "selection"]);
    expect(sectionsForInclude("policy")).toEqual(["policy"]);
    expect(sectionsForInclude("selection")).toEqual(["selection"]);
  });
});

describe("splitNetworkPolicy", () => {
  it("解析器设置与高级设置互补且不重叠", () => {
    const { networkPolicy, advancedSettings } = splitNetworkPolicy(NETWORK_POLICY_DEFAULTS);
    const advancedKeys = Object.keys(advancedSettings).toSorted();
    expect(advancedKeys).toEqual([
      "blockAaaa",
      "blockedTtlSeconds",
      "cacheEnabled",
      "cacheMaxTtl",
      "cacheMinTtl",
      "cacheOptimistic",
      "cacheSizeMb",
    ]);
    // 互补：两边键集合的并集等于默认配置，交集为空
    const resolverKeys = Object.keys(networkPolicy);
    expect(resolverKeys.filter((key) => advancedKeys.includes(key))).toEqual([]);
    expect([...resolverKeys, ...advancedKeys].toSorted()).toEqual(Object.keys(NETWORK_POLICY_DEFAULTS).toSorted());
  });
});

describe("isSafeSelectionPath", () => {
  it("拒绝绝对路径、协议前缀与上跳", () => {
    expect(isSafeSelectionPath("sources/a.txt")).toBe(true);
    expect(isSafeSelectionPath("/etc/passwd")).toBe(false);
    expect(isSafeSelectionPath("https://evil.example/x")).toBe(false);
    expect(isSafeSelectionPath("sources/../../etc")).toBe(false);
    expect(isSafeSelectionPath("   ")).toBe(false);
  });
});

describe("buildSnapshotStable / buildEtag", () => {
  it("同一内容两次哈希一致，且不含时间字段", () => {
    const first = buildSnapshotStable(stableInput());
    const second = buildSnapshotStable(stableInput());
    expect(first).toBe(second);
    expect(first).not.toContain("generatedAt");
    expect(buildEtag(first)).toBe(buildEtag(second));
    expect(buildEtag(first)).toMatch(/^W\/"[0-9a-f]{32}"$/);
  });

  it("条目版本变化即换 ETag（条目写不清空策略版本）", () => {
    const base = buildEtag(buildSnapshotStable(stableInput()));
    const bumped = buildEtag(buildSnapshotStable(stableInput({ entriesRevision: 8 })));
    expect(bumped).not.toBe(base);
  });
});

describe("matchesIfNoneMatch", () => {
  const etag = 'W/"0123456789abcdef0123456789abcdef"';

  it("弱比较命中：通配、多值、带 W/ 前缀", () => {
    expect(matchesIfNoneMatch(null, etag)).toBe(false);
    expect(matchesIfNoneMatch("*", etag)).toBe(true);
    expect(matchesIfNoneMatch(etag, etag)).toBe(true);
    expect(matchesIfNoneMatch('W/"other", W/"0123456789abcdef0123456789abcdef"', etag)).toBe(true);
    expect(matchesIfNoneMatch('"0123456789abcdef0123456789abcdef"', etag)).toBe(true);
    expect(matchesIfNoneMatch('W/"deadbeef"', etag)).toBe(false);
  });
});
