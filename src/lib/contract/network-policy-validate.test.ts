/**
 * 网络策略语义校验单测（P2-04，APP API-49）。
 *
 * 覆盖只读字段、超时步进、拦截地址族、缓存 TTL 关系与能力位闭集。
 */
import { describe, expect, it } from "bun:test";

import { NETWORK_POLICY_DEFAULTS } from "./network-policy";
import { validateNetworkPolicyInput } from "./network-policy-validate";

describe("validateNetworkPolicyInput（P2-04）", () => {
  it("空参回落到默认策略且无问题", () => {
    const { problems, readOnlyFields, policy } = validateNetworkPolicyInput({});
    expect(problems).toEqual([]);
    expect(readOnlyFields).toEqual([]);
    expect(policy).toEqual({
      resolutionMode: NETWORK_POLICY_DEFAULTS.resolutionMode,
      dnsMode: NETWORK_POLICY_DEFAULTS.dnsMode,
      upstreams: [],
      upstreamMode: NETWORK_POLICY_DEFAULTS.upstreamMode,
      timeoutMs: NETWORK_POLICY_DEFAULTS.timeoutMs,
      bootstrapDns: [],
      fallbackUpstreams: [],
      cacheEnabled: true,
      cacheSizeMb: NETWORK_POLICY_DEFAULTS.cacheSizeMb,
      cacheOptimistic: false,
      cacheMinTtl: 0,
      cacheMaxTtl: NETWORK_POLICY_DEFAULTS.cacheMaxTtl,
      blockMode: "nxdomain",
      blockCustomIps: [],
      blockedTtlSeconds: 0,
      blockAaaa: false,
    });
  });

  it("只读字段出现即登记（`policyId` 为路径参数不登记）", () => {
    const { readOnlyFields } = validateNetworkPolicyInput({
      revision: 3,
      updatedAt: "2026-11-20T00:00:00.000Z",
      updatedByDeviceId: "dev_1",
      policyId: "pp_01",
    });
    expect(readOnlyFields).toEqual(["revision", "updatedAt", "updatedByDeviceId"]);
  });

  it("`timeoutMs` 非 500 步进 → EC-64 step_invalid", () => {
    const { problems } = validateNetworkPolicyInput({ timeoutMs: 5200 });
    expect(problems).toContainEqual({ code: "EC-64", field: "timeoutMs", reason: "step_invalid" });
  });

  it("`timeoutMs` 越界 → EC-64 out_of_range", () => {
    const { problems } = validateNetworkPolicyInput({ timeoutMs: 500 });
    expect(problems).toContainEqual({ code: "EC-64", field: "timeoutMs", reason: "out_of_range" });
  });

  it("`custom_ip` 需 1~2 条地址，缺省即报错", () => {
    const { problems } = validateNetworkPolicyInput({ blockMode: "custom_ip" });
    expect(problems).toContainEqual({
      code: "EC-64",
      field: "blockCustomIps",
      reason: "count_out_of_range",
    });
  });

  it("通配地址与同族重复都被拒绝", () => {
    const wildcard = validateNetworkPolicyInput({
      blockMode: "custom_ip",
      blockCustomIps: ["0.0.0.0"],
    });
    expect(wildcard.problems.map((item) => item.reason)).toContain("wildcard_forbidden");

    const duplicate = validateNetworkPolicyInput({
      blockMode: "custom_ip",
      blockCustomIps: ["1.1.1.1", "2.2.2.2"],
    });
    expect(duplicate.problems.map((item) => item.reason)).toContain("family_duplicate");
  });

  it("`custom_ip` 给 IPv4 + IPv6 各一条合法", () => {
    const { problems, policy } = validateNetworkPolicyInput({
      blockMode: "custom_ip",
      blockCustomIps: ["1.1.1.1", "::1"],
    });
    expect(problems).toEqual([]);
    expect(policy.blockCustomIps).toEqual(["1.1.1.1", "::1"]);
  });

  it("非 `custom_ip` 带地址 → EC-64 not_allowed_for_block_mode", () => {
    const { problems } = validateNetworkPolicyInput({
      blockMode: "nxdomain",
      blockCustomIps: ["1.1.1.1"],
    });
    expect(problems).toContainEqual({
      code: "EC-64",
      field: "blockCustomIps",
      reason: "not_allowed_for_block_mode",
    });
  });

  it("`cacheMaxTtl < cacheMinTtl` → EC-64 ttl_range_invalid", () => {
    const { problems } = validateNetworkPolicyInput({ cacheMinTtl: 600, cacheMaxTtl: 60 });
    expect(problems).toContainEqual({
      code: "EC-64",
      field: "cacheMaxTtl",
      reason: "ttl_range_invalid",
    });
  });

  it("未知能力位 → EC-64 CAPABILITY_UNSUPPORTED", () => {
    const { problems } = validateNetworkPolicyInput({ requiredCapabilities: ["CAP-77"] });
    expect(problems).toContainEqual({
      code: "EC-64",
      field: "requiredCapabilities",
      reason: "CAPABILITY_UNSUPPORTED",
    });
  });

  it("`encrypted` 缺 `dnsMode` → EC-64 required", () => {
    const { problems } = validateNetworkPolicyInput({
      resolutionMode: "encrypted",
      upstreams: ["https://dns.example/dns-query"],
    });
    expect(problems).toContainEqual({ code: "EC-64", field: "dnsMode", reason: "required" });
  });

  it("`system` 下不安全上游不报错（只占位）", () => {
    const { problems, policy } = validateNetworkPolicyInput({
      resolutionMode: "system",
      upstreams: ["ftp://dns.example"],
    });
    expect(problems).toEqual([]);
    expect(policy.upstreams[0]?.url).toBe("ftp://dns.example");
  });
});
