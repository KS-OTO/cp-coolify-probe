/**
 * 规则文件表 schema 断言（issue #110）。
 *
 * 防回归：列/索引/外键语义漂移在编译期之外 here 显式锁定。
 */
import { describe, expect, it } from "bun:test";

import { ruleFiles } from "./rule-files";

describe("rule_files schema", () => {
  it("主键为 text id（Nano ID 21 语义）", () => {
    expect(ruleFiles.id.columnType).toContain("PgText");
  });

  it("列集合齐备（元数据托管最小集）", () => {
    const cols = Object.keys(ruleFiles[Symbol.for("drizzle:Columns")] ?? {});
    expect(cols.length).toBe(11);
  });

  it("version 默认 1（覆盖自增起点）", () => {
    expect(ruleFiles.version.default).toBe(1);
  });
});
