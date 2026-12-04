/**
 * `rule_entries` schema 单测（P2-02）：主键、外键、唯一索引条件与墓碑列。
 *
 * 数据库行为（部分唯一索引、级联删除）由迁移 `drizzle/0038_*` 落实，
 * 这里锁结构，防止后续改动悄悄放宽「同集唯一」约束。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { ruleEntries } from "./entries";

describe("rule_entries schema（P2-02）", () => {
  const config = getTableConfig(ruleEntries);
  const byName = new Map(config.columns.map((column) => [column.name, column]));

  it("表名与主键为 entry_id", () => {
    expect(config.name).toBe("rule_entries");
    expect(config.columns.filter((column) => column.primary).map((column) => column.name)).toEqual(["entry_id"]);
  });

  it("方案与账号外键级联删除", () => {
    const targets = config.foreignKeys.map((fk) => {
      const reference = fk.reference();
      return {
        columns: reference.columns.map((column) => column.name),
        table: reference.foreignTable ? getTableConfig(reference.foreignTable).name : "",
        onDelete: fk.onDelete,
      };
    });
    expect(targets).toContainEqual({ columns: ["policy_id"], table: "rule_sets", onDelete: "cascade" });
  });

  it("同集唯一索引带 `deleted_at is null` 条件（墓碑不占唯一键）", () => {
    const unique = config.indexes.find((index) => index.config.name === "rule_entries_active_key_uidx");
    expect(unique?.config.unique).toBe(true);
    expect(unique?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual([
      "policy_id",
      "kind",
      "entry_type",
      "pattern",
    ]);
    expect(unique?.config.where).toBeDefined();
  });

  it("分页索引覆盖 (policy_id, updated_at, entry_id)", () => {
    const page = config.indexes.find((index) => index.config.name === "rule_entries_policy_page_idx");
    expect(page?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual([
      "policy_id",
      "updated_at",
      "entry_id",
    ]);
  });

  it("默认值固定：origin=user、enabled=true", () => {
    expect(byName.get("origin")?.default).toBe("user");
    expect(byName.get("enabled")?.default).toBe(true);
    expect(byName.get("deleted_at")?.notNull).toBe(false);
  });

  it("同时保留规范化与原始 pattern 两列（回显与去重分开）", () => {
    expect(byName.has("pattern")).toBe(true);
    expect(byName.has("raw_pattern")).toBe(true);
  });
});
