import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { deviceCode } from "./device-code";

/**
 * device_code 表 schema 契约（官方 deviceAuthorization 插件，RFC 8628）。
 *
 * 列名与 better-auth `schema.deviceCode` 一一对应；drizzle 迁移产物的列/索引
 * 形状由此处 DDL 断言锁定，避免「插件写库 500（model deviceCode not found）」
 * 或唯一约束缺失导致并发签发重试失效。
 */
describe("device-code schema 导出", () => {
  it("包含官方插件要求的全部字段", () => {
    const columns = Object.keys(deviceCode);
    for (const column of [
      "id",
      "deviceCode",
      "userCode",
      "userId",
      "expiresAt",
      "status",
      "lastPolledAt",
      "pollingInterval",
      "clientId",
      "scope",
    ]) {
      expect(columns, `缺列 ${column}`).toContain(column);
    }
  });

  it("必填列非空（deviceCode/userCode/expiresAt/status）", () => {
    expect(deviceCode.deviceCode.notNull).toBe(true);
    expect(deviceCode.userCode.notNull).toBe(true);
    expect(deviceCode.expiresAt.notNull).toBe(true);
    expect(deviceCode.status.notNull).toBe(true);
  });

  it("可空列符合插件语义（未认领 userId / 未轮询 lastPolledAt）", () => {
    expect(deviceCode.userId.notNull).toBe(false);
    expect(deviceCode.lastPolledAt.notNull).toBe(false);
    expect(deviceCode.clientId.notNull).toBe(false);
    expect(deviceCode.scope.notNull).toBe(false);
  });
});

const config = getTableConfig(deviceCode);

describe("device_code DDL 形状（表名 / 索引）", () => {
  it("物理表名与列名均为 snake_case", () => {
    expect(config.name).toBe("device_code");
    expect(config.columns.map((column) => column.name).toSorted()).toEqual([
      "client_id",
      "device_code",
      "expires_at",
      "id",
      "last_polled_at",
      "polling_interval",
      "scope",
      "status",
      "user_code",
      "user_id",
    ]);
  });

  it("deviceCode / userCode 各建唯一索引（生成冲突重试依赖唯一约束）", () => {
    const uniqueIndexes = config.indexes.filter((entry) => entry.config.unique);
    expect(uniqueIndexes).toHaveLength(2);
    expect(
      uniqueIndexes.map((entry) => entry.config.columns.map((column) => "name" in column && column.name)).toSorted(),
    ).toEqual([["device_code"], ["user_code"]]);
  });

  it("expiresAt 建普通索引（过期扫描）", () => {
    const expiresIndex = config.indexes.find(
      (entry) =>
        !entry.config.unique && entry.config.columns.some((column) => "name" in column && column.name === "expires_at"),
    );
    expect(expiresIndex).toBeDefined();
  });
});
