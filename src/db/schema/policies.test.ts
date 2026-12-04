import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { ruleSets } from "./policies";

describe("rule_sets schema（P2-01）", () => {
  const config = getTableConfig(ruleSets);

  it("表名与主键为 policy_id", () => {
    expect(config.name).toBe("rule_sets");
    const pk = config.columns.filter((column) => column.primary);
    expect(pk.map((column) => column.name)).toEqual(["policy_id"]);
  });

  it("账号外键指向 users.id 且级联删除", () => {
    const foreign = config.foreignKeys.find((fk) => {
      const reference = fk.reference();
      return reference.columns.some((column) => column.name === "account_id");
    });
    expect(foreign).toBeDefined();
    const reference = foreign?.reference();
    expect(reference?.foreignTable).toBeDefined();
    expect(reference?.foreignColumns.map((column) => column.name)).toEqual(["id"]);
    expect(foreign?.onDelete).toBe("cascade");
  });

  it("非归档方案部分唯一索引（并发建集兜底）", () => {
    const unique = config.indexes.find((index) => index.config.name === "rule_sets_account_active_uidx");
    expect(unique).toBeDefined();
    expect(unique?.config.unique).toBe(true);
    expect(unique?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual(["account_id"]);
    // 条件必须落在 status='active'（归档集不占额度）
    expect(unique?.config.where).toBeDefined();
  });

  it("版本列互相独立且默认值固定", () => {
    const byName = new Map(config.columns.map((column) => [column.name, column]));
    expect(byName.get("policy_revision")?.default).toBe(1);
    expect(byName.get("entries_revision")?.default).toBe(0);
    expect(byName.get("network_policy_revision")?.default).toBe(1);
    expect(byName.get("status")?.default).toBe("active");
    expect(byName.get("merge_spec_version")?.default).toBe("1");
  });

  it("不承载任何规则正文列（C-34 边界）", () => {
    const names = config.columns.map((column) => column.name);
    for (const forbidden of ["pattern", "rules", "bundle", "signature"]) {
      expect(names).not.toContain(forbidden);
    }
  });
});
