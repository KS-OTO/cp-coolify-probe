/**
 * `network_policies` schema 单测（P2-04）。
 *
 * 与方案 1:1（`policy_id` 主键 + 级联删除），版本列不在本表（以 `rule_sets` 为准）。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { networkPolicies } from "./network-policies";

describe("network_policies schema（P2-04）", () => {
  const config = getTableConfig(networkPolicies);
  const byName = new Map(config.columns.map((column) => [column.name, column]));

  it("表名与主键为 policy_id", () => {
    expect(config.name).toBe("network_policies");
    expect(config.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(["policy_id"]);
  });

  it("外键指向 rule_sets 且级联删除", () => {
    const targets = config.foreignKeys.map((fk) => {
      const reference = fk.reference();
      return {
        columns: reference.columns.map((column) => column.name),
        table: reference.foreignTable ? getTableConfig(reference.foreignTable).name : "",
        onDelete: fk.onDelete,
      };
    });
    expect(targets).toEqual([{ columns: ["policy_id"], table: "rule_sets", onDelete: "cascade" }]);
  });

  it("默认值与 APP API-49 一致（system / 5000ms / 16MB / nxdomain）", () => {
    expect(byName.get("resolution_mode")?.default).toBe("system");
    expect(byName.get("timeout_ms")?.default).toBe(5000);
    expect(byName.get("cache_size_mb")?.default).toBe(16);
    expect(byName.get("cache_max_ttl")?.default).toBe(86400);
    expect(byName.get("block_mode")?.default).toBe("nxdomain");
    expect(byName.get("cache_enabled")?.default).toBe(true);
    expect(byName.get("block_aaaa")?.default).toBe(false);
  });

  it("jsonb 列承载数组字段", () => {
    for (const name of ["upstreams", "bootstrap_dns", "fallback_upstreams", "block_custom_ips"] as const) {
      expect(byName.get(name)?.columnType, name).toBe("PgJsonb");
      expect(byName.get(name)?.notNull, name).toBe(true);
    }
  });

  it("不同步存版本号（版本真源在 rule_sets）", () => {
    expect(byName.has("revision")).toBe(false);
    expect(byName.has("policy_revision")).toBe(false);
    expect(byName.has("network_policy_revision")).toBe(false);
  });
});
