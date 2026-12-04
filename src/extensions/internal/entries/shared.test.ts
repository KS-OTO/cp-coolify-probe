/**
 * 条目域共享件单测（P2-02）：DTO 映射、游标、频控与错误映射。
 *
 * 这些 helper 是四个端点的公共骨架，映射错了会让端侧拿到错码。
 */
import { describe, expect, it, mock, beforeEach } from "bun:test";

import { EntryDomainError, type EntryRecord, type QuotaUsage } from "@/data/entries";
import { IdempotencyDomainError } from "@/data/idempotency";

const policyDal = {
  readPolicy: mock(async (_policyId: string): Promise<unknown> => null),
};

const entryDal = {
  countQuotaUsage: mock(async (_accountId: string): Promise<QuotaUsage> => ({ blacklist: 0, whitelist: 0, total: 0 })),
};

mock.module("@/data/policies", () => policyDal);
mock.module("@/data/entries", async () => {
  const actual = await import("@/data/entries");
  return { ...actual, ...entryDal };
});

const {
  DEFAULT_PAGE_SIZE,
  WRITE_CODES,
  quotaError,
  quotaSnapshot,
  quotaSummary,
  toBreakdown,
  toDto,
  toKindFilter,
  decodeCursor,
  encodeCursor,
  mapEntryError,
  normalizeOrThrow,
  requireOwnedPolicy,
  resolvePatternInput,
  resetEntryRateLimits,
  READ_LIMIT,
  READ_LIMIT_MAX,
  WRITE_LIMIT,
  WRITE_LIMIT_MAX,
  WINDOW_MS,
} = await import("./shared");

/** 条目行夹具 */
function record(overrides: Partial<EntryRecord> = {}): EntryRecord {
  return {
    entryId: "rle_00000000000000000000000001",
    policyId: "pp_00000000000000000000000001",
    accountId: "acc_1",
    kind: "blacklist",
    entryType: "domain",
    pattern: "ads.example.com",
    rawPattern: "HTTPS://Ads.Example.com",
    origin: "user",
    sourceId: null,
    note: null,
    category: null,
    enabled: true,
    createdAt: new Date("2026-11-21T00:00:00.000Z"),
    updatedAt: new Date("2026-11-21T01:00:00.000Z"),
    ...overrides,
  };
}

/** 取错误码 */
function codeOf(error: unknown): string {
  return error instanceof Error && "code" in error ? String(error.code) : "";
}

beforeEach(() => {
  policyDal.readPolicy.mockReset();
  policyDal.readPolicy.mockImplementation(async () => null);
  entryDal.countQuotaUsage.mockReset();
  entryDal.countQuotaUsage.mockImplementation(async () => ({
    blacklist: 0,
    whitelist: 0,
    total: 0,
  }));
  resetEntryRateLimits();
});

describe("常量", () => {
  it("频控与分页默认值与 APP 一致", () => {
    expect(READ_LIMIT_MAX).toBe(60);
    expect(WRITE_LIMIT_MAX).toBe(30);
    expect(WINDOW_MS).toBe(60_000);
    expect(DEFAULT_PAGE_SIZE).toBe(50);
    expect(READ_LIMIT.limit).toBe(60);
    expect(WRITE_LIMIT.limit).toBe(30);
    expect(WRITE_CODES.invalidField).toBe("EC-55");
    expect(WRITE_CODES.replay).toBe("EC-98");
  });
});

describe("toDto", () => {
  it("回显原始 pattern、规范化值另列", () => {
    const dto = toDto(record());
    expect(dto.pattern).toBe("HTTPS://Ads.Example.com");
    expect(dto.normalizedPattern).toBe("ads.example.com");
    expect(dto.readOnly).toBe(false);
    expect(dto.ruleClass).toBe("user_black");
    expect(dto.createdAt).toBe("2026-11-21T00:00:00.000Z");
  });

  it("白名单用户条目 ruleClass=user_white", () => {
    expect(toDto(record({ kind: "whitelist" })).ruleClass).toBe("user_white");
  });

  it("来源条目只读，community/official 由 sourceId 区分", () => {
    const community = toDto(record({ origin: "source", sourceId: "community_1" }));
    expect(community.readOnly).toBe(true);
    expect(community.ruleClass).toBe("community");
    expect(toDto(record({ origin: "source", sourceId: null })).ruleClass).toBe("official");
  });
});

describe("toBreakdown / quotaSummary", () => {
  it("community/official 恒为 0，其余用同一额度", () => {
    const breakdown = toBreakdown({ blacklist: 2, whitelist: 1, total: 3 }, 5000);
    expect(breakdown.blacklist).toEqual({ used: 2, quota: 5000 });
    expect(breakdown.whitelist).toEqual({ used: 1, quota: 5000 });
    expect(breakdown.total).toEqual({ used: 3, quota: 5000 });
    expect(breakdown.community).toEqual({ used: 0, quota: 0 });
    expect(breakdown.official).toEqual({ used: 0, quota: 0 });
  });

  it("账号级摘要用 used/limit 而非 used/quota", () => {
    expect(quotaSummary(7, 5000)).toEqual({ used: 7, limit: 5000 });
  });
});

describe("游标", () => {
  it("编码后可解回同一锚点", () => {
    const cursor = encodeCursor(record());
    expect(decodeCursor(cursor)).toEqual({
      updatedAt: new Date("2026-11-21T01:00:00.000Z"),
      entryId: "rle_00000000000000000000000001",
    });
  });

  it("非法游标一律 undefined（回退首屏）", () => {
    for (const raw of ["", "not-base64", Buffer.from("{}").toString("base64url")]) {
      expect(decodeCursor(raw), raw).toBeUndefined();
    }
  });
});

describe("toKindFilter", () => {
  it("custom 视为黑名单，未知值不过滤", () => {
    expect(toKindFilter("custom")).toBe("blacklist");
    expect(toKindFilter("blacklist")).toBe("blacklist");
    expect(toKindFilter("whitelist")).toBe("whitelist");
    expect(toKindFilter(undefined)).toBeUndefined();
    expect(toKindFilter("community")).toBeUndefined();
  });
});

describe("requireOwnedPolicy", () => {
  it("方案不存在或跨账号 → 403 EC-29", async () => {
    policyDal.readPolicy.mockImplementation(async () => null);
    expect(codeOf(await requireOwnedPolicy("pp_1", "acc_1").catch((error) => error))).toBe("EC-29");
    policyDal.readPolicy.mockImplementation(async () => ({ policyId: "pp_1", accountId: "acc_2", status: "active" }));
    expect(codeOf(await requireOwnedPolicy("pp_1", "acc_1").catch((error) => error))).toBe("EC-29");
  });

  it("归档方案 → 422 EC-55（reason=archived）", async () => {
    policyDal.readPolicy.mockImplementation(async () => ({ policyId: "pp_1", accountId: "acc_1", status: "archived" }));
    const error = await requireOwnedPolicy("pp_1", "acc_1").catch((thrown: unknown) => thrown);
    expect(codeOf(error)).toBe("EC-55");
    expect((error as { data?: { reason?: string } }).data?.reason).toBe("archived");
  });

  it("归属正确且 active 时通过", async () => {
    policyDal.readPolicy.mockImplementation(async () => ({ policyId: "pp_1", accountId: "acc_1", status: "active" }));
    await expect(requireOwnedPolicy("pp_1", "acc_1")).resolves.toBeUndefined();
  });
});

describe("resolvePatternInput", () => {
  it("同时给 pattern 与 domain → 422 mutually_exclusive", () => {
    const error = (() => {
      try {
        resolvePatternInput({ pattern: "a.com", domain: "b.com" });
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(codeOf(error)).toBe("EC-55");
    expect((error as { data?: { reason?: string } }).data?.reason).toBe("mutually_exclusive");
  });

  it("都不给 → 422 required", () => {
    const error = (() => {
      try {
        resolvePatternInput({});
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect((error as { data?: { reason?: string } }).data?.reason).toBe("required");
  });

  it("只给 domain 时取 domain", () => {
    expect(resolvePatternInput({ domain: "a.com" })).toEqual({ raw: "a.com" });
  });
});

describe("normalizeOrThrow", () => {
  it("白名单给正则 → 422 EC-55 entryType/not_allowed_for_kind", () => {
    const error = (() => {
      try {
        normalizeOrThrow("/ads/", "whitelist", "regex");
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(codeOf(error)).toBe("EC-55");
    expect((error as { data?: { field?: string } }).data?.field).toBe("entryType");
  });

  it("语法非法 → 422 EC-20 带 reason", () => {
    const error = (() => {
      try {
        normalizeOrThrow("localhost", "blacklist", undefined);
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(codeOf(error)).toBe("EC-20");
    expect((error as { data?: { reason?: string } }).data?.reason).toBe("syntax");
  });

  it("合法值返回规范化 pattern 与类型", () => {
    expect(normalizeOrThrow("HTTPS://Ads.Example.com/x", "blacklist", undefined)).toEqual({
      pattern: "ads.example.com",
      entryType: "domain",
    });
  });
});

describe("quotaSnapshot / quotaError", () => {
  it("额度取 free 档 5000，明细与用量对齐", async () => {
    entryDal.countQuotaUsage.mockImplementation(async () => ({
      blacklist: 3,
      whitelist: 1,
      total: 4,
    }));
    const snapshot = await quotaSnapshot("acc_1");
    expect(snapshot.quota).toBe(5000);
    expect(snapshot.breakdown.total).toEqual({ used: 4, quota: 5000 });
  });

  it("超限错误带当前用量与额度", () => {
    const error = quotaError({ blacklist: 5000, whitelist: 0, total: 5000 }, 5000);
    expect(error.code).toBe("EC-22");
    expect(error.data).toEqual({ used: 5000, quota: 5000 });
  });
});

describe("mapEntryError", () => {
  const cases: Array<[EntryDomainError, string]> = [
    [new EntryDomainError("POLICY_NOT_FOUND", "x"), "EC-29"],
    [new EntryDomainError("ARCHIVED", "x"), "EC-55"],
    [new EntryDomainError("NOT_FOUND", "x"), "EC-50"],
    [new EntryDomainError("DUPLICATE", "黑名单重复"), "EC-21"],
    [new EntryDomainError("DUPLICATE", "白名单重复"), "EC-23"],
    [new EntryDomainError("CONFLICT", "黑白冲突"), "EC-21"],
    [new EntryDomainError("QUOTA_EXCEEDED", "额度满"), "EC-22"],
    [new EntryDomainError("REVISION_CONFLICT", "旧版本"), "EC-82"],
    [new EntryDomainError("SOURCE_READONLY", "只读"), "EC-29"],
  ];

  it("领域错误逐码映射", () => {
    for (const [error, expected] of cases) {
      expect(codeOf(mapEntryError(error)), error.code).toBe(expected);
    }
  });

  it("冲突错误带 conflictList，只读错误带 COPY_AS_USER", () => {
    const conflict = mapEntryError(
      new EntryDomainError("CONFLICT", "黑白冲突", [{ entryId: "rle_1", kind: "whitelist", pattern: "a.com" }]),
    );
    expect((conflict as { data?: { conflictList?: unknown[] } }).data?.conflictList).toHaveLength(1);
    const readonly = mapEntryError(new EntryDomainError("SOURCE_READONLY", "只读"));
    expect((readonly as { data?: { hint?: string } }).data?.hint).toBe("COPY_AS_USER");
  });

  it("幂等冲突 → 409 EC-98，其它错误原样返回", () => {
    expect(codeOf(mapEntryError(new IdempotencyDomainError("同键不同体")))).toBe("EC-98");
    const plain = new Error("boom");
    expect(mapEntryError(plain)).toBe(plain);
  });
});
