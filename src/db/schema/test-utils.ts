/**
 * Schema 单测共享断言（测试基建，豁免同名测试门禁）。
 */
import { expect } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";
import type { PgTable } from "drizzle-orm/pg-core";

/** 表结构期望 */
export interface TableShapeExpectation {
  /** 物理表名 */
  name: string;
  /** 主键列 */
  primary: string[];
  /** 外键删除语义（缺省不断言） */
  onDelete?: "cascade" | "set null" | "set default" | "restrict" | "no action";
  /** 外键目标列（缺省不断言） */
  foreignColumn?: string;
  /** 必须存在的索引名 */
  indexes?: string[];
}

/**
 * 断言表名、主键、外键删除语义与索引。
 *
 * @param table - Drizzle 表
 * @param expected - 期望形状
 */
export function expectTableShape(table: PgTable, expected: TableShapeExpectation): void {
  const config = getTableConfig(table);
  expect(config.name).toBe(expected.name);
  expect(config.columns.flatMap((column) => (column.primary ? [column.name] : []))).toEqual(
    expected.primary,
  );
  if (expected.onDelete !== undefined) {
    expect(config.foreignKeys[0]?.onDelete).toBe(expected.onDelete);
  }
  if (expected.foreignColumn !== undefined) {
    expect(config.foreignKeys[0]?.reference().foreignColumns.map((column) => column.name)).toEqual([
      expected.foreignColumn,
    ]);
  }
  for (const index of expected.indexes ?? []) {
    expect(config.indexes.map((entry) => entry.config.name)).toContain(index);
  }
}
