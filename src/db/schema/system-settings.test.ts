/**
 * system_settings 表 schema 测试（src/db/schema/system-settings.ts）
 *
 * - 表导出、键值列结构
 * - key 唯一索引（防重复键）
 */
import { describe, it, expect } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { systemSettings } from "./system-settings";
import type { SystemSettingsRow, SystemSettingsInsert } from "./system-settings";

describe("system_settings 表 schema (src/db/schema/system-settings.ts)", () => {
  it("导出 systemSettings 表定义", () => {
    expect(systemSettings).toBeDefined();
    expect(typeof systemSettings).toBe("object");
  });

  it("含 key/value 列且 key 非空", () => {
    expect(systemSettings.key).toBeDefined();
    expect(systemSettings.value).toBeDefined();
    expect(systemSettings.key.notNull).toBe(true);
    expect(systemSettings.value.notNull).toBe(true);
  });

  it("类型导出可被引用", () => {
    // 仅类型层面验证：可赋值性由 tsc 保证
    const row = null as unknown as SystemSettingsRow;
    const insert = null as unknown as SystemSettingsInsert;
    expect(row).toBeNull();
    expect(insert).toBeNull();
  });
});

/** DDL 配置：getTableConfig 实例化列外键回调与额外配置回调（唯一索引）。 */
const settingsConfig = getTableConfig(systemSettings);

describe("system_settings 表 DDL 形状（唯一索引 / 外键）", () => {
  it("key 建唯一索引：同一参数键全表唯一", () => {
    expect(settingsConfig.indexes).toHaveLength(1);
    const unique = settingsConfig.indexes[0];
    expect(unique.config.unique).toBe(true);
    expect(unique.config.name).toBe("system_settings_key_idx");
    expect(unique.config.columns.map((column) => ("name" in column ? column.name : undefined))).toEqual(["key"]);
  });

  it("updated_by 外键指向 users.id 且置空删除（保留参数记录）", () => {
    const fk = settingsConfig.foreignKeys[0];
    expect(fk.reference().columns.map((column) => column.name)).toEqual(["updated_by"]);
    expect(fk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("users");
    expect(fk.onDelete).toBe("set null");
  });
});
