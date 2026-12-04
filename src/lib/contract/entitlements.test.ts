import { describe, expect, it } from "bun:test";

import {
  DEFAULT_ENTITLEMENT_TIER,
  MAX_POLICIES,
  POLICY_NAME_MAX,
  POLICY_NAME_MIN,
  RULE_QUOTA_LIMITS,
  normalizeEntitlementTier,
  normalizePolicyName,
  ruleQuotaLimit,
} from "./entitlements";

describe("entitlements（APP API-58/API-11 额度口径）", () => {
  it("档位额度与方案上限为冻结值", () => {
    expect(RULE_QUOTA_LIMITS).toEqual({ free: 5000, plus: 10_000, pro: 20_000 });
    expect(MAX_POLICIES).toBe(1);
    expect(DEFAULT_ENTITLEMENT_TIER).toBe("free");
  });

  it("未知档位回落 free", () => {
    expect(normalizeEntitlementTier("pro")).toBe("pro");
    expect(normalizeEntitlementTier("FREE")).toBe("free");
    expect(normalizeEntitlementTier("enterprise")).toBe("free");
    expect(normalizeEntitlementTier(undefined)).toBe("free");
  });

  it("默认档位额度为 free（不伪造高价档）", () => {
    expect(ruleQuotaLimit()).toBe(5000);
    expect(ruleQuotaLimit("pro")).toBe(20_000);
  });

  it("方案名校验：trim、1~30 码点、禁控制字符", () => {
    expect(normalizePolicyName("  家用  ")).toBe("家用");
    expect(normalizePolicyName("a")).toBe("a");
    expect(normalizePolicyName("防".repeat(POLICY_NAME_MAX))).toBe("防".repeat(POLICY_NAME_MAX));
    expect(normalizePolicyName("防".repeat(POLICY_NAME_MAX + 1))).toBeNull();
    expect(normalizePolicyName("")).toBeNull();
    expect(normalizePolicyName("   ")).toBeNull();
    expect(normalizePolicyName("a\u0000b")).toBeNull();
    expect(normalizePolicyName(`${"😀".repeat(POLICY_NAME_MIN)} 表情`)).toBe("😀 表情");
  });
});
