/**
 * `stats_consents` schema 形状测试（P1-10）。
 *
 * 用户故事（C-32/C-44）：纪元必须单调可比较、台账必须一台设备一行，
 * 且同意记录不得存任何统计正文——否则「撤回即删除」无法成立。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { statsConsents } from "./consent";

describe("statsConsents", () => {
  const config = getTableConfig(statsConsents);

  it("consent_id 唯一，供端侧对账引用", () => {
    const column = config.columns.find((item) => item.name === "consent_id");
    expect(column?.isUnique).toBe(true);
    expect(config.indexes.some((index) => index.config.unique)).toBe(false);
  });

  it("纪元与版本字段齐备，且不带任何统计正文列", () => {
    const names = config.columns.map((column) => column.name);
    expect(names).toContain("consent_epoch");
    expect(names).toContain("policy_version");
    expect(names).toContain("consent_version");
    expect(names).toContain("consented_at");
    expect(names).toContain("revoked_at");
    for (const forbidden of ["payload", "domains", "buckets", "queries"]) {
      expect(names).not.toContain(forbidden);
    }
  });
});
