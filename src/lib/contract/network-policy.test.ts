/**
 * 网络策略契约常量单测（P2-04，APP API-49）。
 *
 * 锁定 `limits` / 能力并集 / 只读字段 / 默认策略与 PUT 入参结构，
 * 避免后续改动悄悄放宽字段范围（APP 会按 `limits` 渲染表单上下限）。
 */
import { describe, expect, it } from "bun:test";

import {
  CAPABILITY_UNION,
  NETWORK_POLICY_DEFAULTS,
  NETWORK_POLICY_LIMITS,
  NETWORK_POLICY_READ_ONLY_FIELDS,
  isIpLiteral,
  networkPolicyPutSchema,
} from "./network-policy";

describe("network-policy 契约常量（P2-04）", () => {
  it("limits 与 APP `03` API-49 冻结值一致", () => {
    expect(NETWORK_POLICY_LIMITS.upstreams).toEqual({ min: 1, max: 10 });
    expect(NETWORK_POLICY_LIMITS.bootstrapDns).toEqual({ min: 0, max: 3 });
    expect(NETWORK_POLICY_LIMITS.fallbackUpstreams).toEqual({ min: 0, max: 10 });
    expect(NETWORK_POLICY_LIMITS.timeoutMs).toEqual({ min: 1000, max: 10000, step: 500 });
    expect(NETWORK_POLICY_LIMITS.cacheSizeMb).toEqual({ min: 1, max: 64 });
    expect(NETWORK_POLICY_LIMITS.ttlSec).toEqual({ min: 0, max: 86400 });
    expect(NETWORK_POLICY_LIMITS.blockCustomIps).toEqual({ min: 1, max: 2 });
    expect([...NETWORK_POLICY_LIMITS.resolutionModes]).toEqual(["system", "encrypted"]);
  });

  it("能力并集为 `08` 定义的 CAP 闭集子集", () => {
    expect([...CAPABILITY_UNION]).toEqual(["CAP-02", "CAP-04", "CAP-05", "CAP-09"]);
  });

  it("只读字段恰为版本与写入者四项", () => {
    expect([...NETWORK_POLICY_READ_ONLY_FIELDS]).toEqual(["revision", "updatedAt", "updatedByDeviceId", "policyId"]);
  });

  it("默认策略为 `system` + 缓存开启 + 16 MB", () => {
    expect(NETWORK_POLICY_DEFAULTS.resolutionMode).toBe("system");
    expect(NETWORK_POLICY_DEFAULTS.dnsMode).toBeNull();
    expect(NETWORK_POLICY_DEFAULTS.timeoutMs).toBe(5000);
    expect(NETWORK_POLICY_DEFAULTS.cacheEnabled).toBe(true);
    expect(NETWORK_POLICY_DEFAULTS.cacheSizeMb).toBe(16);
    expect(NETWORK_POLICY_DEFAULTS.cacheMinTtl).toBe(0);
    expect(NETWORK_POLICY_DEFAULTS.cacheMaxTtl).toBe(86400);
    expect(NETWORK_POLICY_DEFAULTS.blockMode).toBe("nxdomain");
    expect(NETWORK_POLICY_DEFAULTS.revision).toBe(1);
  });

  it("PUT schema 要求 `expectedRevision ≥ 1` 并透传其余字段", () => {
    expect(networkPolicyPutSchema.safeParse({ expectedRevision: 0 }).success).toBe(false);
    expect(networkPolicyPutSchema.safeParse({}).success).toBe(false);
    const parsed = networkPolicyPutSchema.parse({
      expectedRevision: 3,
      resolutionMode: "system",
      timeoutMs: 6000,
    });
    expect(parsed).toEqual({ expectedRevision: 3, resolutionMode: "system", timeoutMs: 6000 });
  });

  it("isIpLiteral 区分 IP 与主机名", () => {
    expect(isIpLiteral("1.1.1.1")).toBe(true);
    expect(isIpLiteral("2606:4700:4700::1111")).toBe(true);
    expect(isIpLiteral("::1")).toBe(true);
    expect(isIpLiteral("dns.example.com")).toBe(false);
    expect(isIpLiteral("256.1.1.1")).toBe(false);
    expect(isIpLiteral("")).toBe(false);
  });
});
