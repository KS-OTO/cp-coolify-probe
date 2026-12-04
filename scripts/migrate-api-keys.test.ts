/**
 * legacy `api_keys` → 插件 `apikey` 迁移脚本测试（A-15/A-26）。
 *
 * 只测纯函数（参数解析、摘要重编码、行映射、计划幂等判定）；`migrateLegacyApiKeys`
 * 的 DB 读写由 `postgres` 直连，不在此单测范围（执行窗口为人工运维，dry-run 默认）。
 */
import { createHash } from "node:crypto";

import { describe, expect, it } from "bun:test";

import { base64UrlEncode, buildPluginKeyRow, parseArgs, planMigration, type LegacyApiKeyRow } from "./migrate-api-keys";

const NOW = new Date("2026-10-30T00:00:00Z");

/**
 * 构造 legacy 行（可覆盖字段）。
 *
 * @param overrides - 覆盖字段
 * @returns legacy 行
 */
function legacyRow(overrides: Partial<LegacyApiKeyRow> = {}): LegacyApiKeyRow {
  return {
    id: "key-1",
    user_id: "user-1",
    name: "CI 部署专用",
    prefix: "otb_live_abcd",
    // SHA-256("otb_live_abcd…") 的等价占位：64 位 hex 即可满足重编码前置校验
    key_hash: "a".repeat(64),
    last_used_at: null,
    expires_at: null,
    status: "active",
    created_at: new Date("2026-01-01T00:00:00Z"),
    revoked_at: null,
    ...overrides,
  };
}

describe("parseArgs（CLI 参数）", () => {
  it("默认 dry-run 且不迁吊销行", () => {
    expect(parseArgs([])).toEqual({ apply: false, includeRevoked: false });
  });

  it("--apply / --include-revoked 独立置位", () => {
    expect(parseArgs(["--apply"])).toEqual({ apply: true, includeRevoked: false });
    expect(parseArgs(["--include-revoked"])).toEqual({ apply: false, includeRevoked: true });
  });
});

describe("base64UrlEncode（hex → base64url，迁移不需明文的关键前提）", () => {
  it("与「先算 SHA-256 再 base64url」同结果（官方 defaultKeyHasher 口径）", () => {
    const plaintext = "otb_live_testvector";
    const digest = createHash("sha256").update(plaintext).digest();
    const expected = Buffer.from(digest).toString("base64url");

    const converted = base64UrlEncode(Buffer.from(digest).toString("hex"));
    expect(converted).toBe(expected);
    // 无填充（官方 encode 传 padding:false）
    expect(converted).not.toContain("=");
  });

  it("非 64 位 hex → null（坏数据绝不静默写入）", () => {
    expect(base64UrlEncode("tooshort")).toBeNull();
    expect(base64UrlEncode("g".repeat(64))).toBeNull();
    expect(base64UrlEncode("")).toBeNull();
  });
});

describe("buildPluginKeyRow（列映射）", () => {
  it("active 行 → enabled=true、config_id=default、metadata 记签发人与来源", () => {
    const row = buildPluginKeyRow(legacyRow(), "Zm9v", NOW);
    expect(row).toMatchObject({
      id: "key-1",
      config_id: "default",
      reference_id: "user-1",
      key: "Zm9v",
      enabled: true,
      start: "otb_live_abcd",
      prefix: null,
      rate_limit_enabled: true,
      rate_limit_time_window: 60_000,
      rate_limit_max: 100,
      permissions: null,
    });
    expect(JSON.parse(row.metadata)).toEqual({
      createdBy: "user-1",
      migratedFrom: "api_keys",
      legacyId: "key-1",
    });
  });

  it("revoked 行 → enabled=false 且 updated_at 取吊销时间", () => {
    const revoked = legacyRow({
      status: "revoked",
      revoked_at: new Date("2026-06-01T00:00:00Z"),
    });
    const row = buildPluginKeyRow(revoked, "Zm9v", NOW);
    expect(row.enabled).toBe(false);
    expect(row.updated_at).toEqual(new Date("2026-06-01T00:00:00Z"));
  });

  it("last_used_at / expires_at 原样搬运", () => {
    const row = buildPluginKeyRow(
      legacyRow({ last_used_at: NOW, expires_at: new Date("2027-01-01T00:00:00Z") }),
      "Zm9v",
      NOW,
    );
    expect(row.last_request).toEqual(NOW);
    expect(row.expires_at).toEqual(new Date("2027-01-01T00:00:00Z"));
  });
});

describe("planMigration（幂等 + 过滤）", () => {
  it("默认只迁 active；吊销行进 skippedRevoked", () => {
    const plan = planMigration(
      [legacyRow(), legacyRow({ id: "key-2", status: "revoked" })],
      new Set(),
      { includeRevoked: false },
      NOW,
    );
    expect(plan.inserts.map((row) => row.id)).toEqual(["key-1"]);
    expect(plan.skippedRevoked).toBe(1);
  });

  it("--include-revoked 时吊销行也写入（enabled=false）", () => {
    const plan = planMigration(
      [legacyRow({ id: "key-2", status: "revoked" })],
      new Set(),
      { includeRevoked: true },
      NOW,
    );
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0]?.enabled).toBe(false);
    expect(plan.skippedRevoked).toBe(0);
  });

  it("摘要已存在 → 跳过（重复执行安全）", () => {
    const row = legacyRow();
    const key = base64UrlEncode(row.key_hash) ?? "";
    const plan = planMigration([row], new Set([key]), { includeRevoked: false }, NOW);
    expect(plan.inserts).toHaveLength(0);
    expect(plan.skippedExisting).toBe(1);
  });

  it("批次内同摘要只写一次（重复明文的坏数据不双写）", () => {
    const duplicated = planMigration(
      [legacyRow({ id: "key-1" }), legacyRow({ id: "key-2", key_hash: "a".repeat(64) })],
      new Set(),
      { includeRevoked: false },
      NOW,
    );
    expect(duplicated.inserts.map((r) => r.id)).toEqual(["key-1"]);
    expect(duplicated.skippedExisting).toBe(1);
  });

  it("不修改调用方传入的集合（纯函数）", () => {
    const existing = new Set<string>();
    planMigration([legacyRow()], existing, { includeRevoked: false }, NOW);
    expect(existing.size).toBe(0);
  });

  it("非法摘要行进 skippedInvalidHash，不进 inserts", () => {
    const plan = planMigration(
      [legacyRow({ id: "key-bad", key_hash: "not-hex" })],
      new Set(),
      { includeRevoked: false },
      NOW,
    );
    expect(plan.skippedInvalidHash).toEqual(["key-bad"]);
    expect(plan.inserts).toHaveLength(0);
  });

  it("空输入 → 全零计划", () => {
    expect(planMigration([], new Set(), { includeRevoked: true }, NOW)).toEqual({
      inserts: [],
      skippedExisting: 0,
      skippedRevoked: 0,
      skippedInvalidHash: [],
    });
  });
});
