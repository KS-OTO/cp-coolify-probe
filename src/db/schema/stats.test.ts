import { describe, expect, it } from "bun:test";

/**
 * `stats_periods` 表结构单测（P3-01）。
 *
 * 锁三件事：单周期一行的复合主键、设备级级联删除、以及「不存原始日志」
 * 这条合规红线（禁止字段一旦建列，删除链就再也清不干净）。
 */
import { getTableConfig } from "drizzle-orm/pg-core";

import { statsPeriods } from "@/db/schema/stats";

describe("stats_periods 表", () => {
  it("表名与列集合符合聚合体口径", () => {
    const config = getTableConfig(statsPeriods);
    expect(config.name).toBe("stats_periods");
    expect(Object.keys(statsPeriods).filter((key) => key !== "enableRLS")).toEqual([
      "deviceId",
      "periodStart",
      "accountId",
      "periodEnd",
      "bucketMinutes",
      "tzOffsetMinutes",
      "totalQueries",
      "p50Hist",
      "dimensions",
      "protocolShare",
      "topDomains",
      "topIps",
      "truncatedDomains",
      "truncatedIps",
      "payloadBytes",
      "kAnonymity",
      "createdAt",
      "updatedAt",
    ]);
  });

  it("主键为 (device_id, period_start)：同键覆盖写而非追加", () => {
    const [primary] = getTableConfig(statsPeriods).primaryKeys;
    expect(primary?.name).toBe("stats_periods_pk");
    expect(primary?.columns.map((column) => column.name)).toEqual(["device_id", "period_start"]);
  });

  it("设备删除时级联清理统计周期", () => {
    const foreignKey = getTableConfig(statsPeriods).foreignKeys[0];
    expect(foreignKey?.onDelete).toBe("cascade");
    const reference = foreignKey?.reference() as { columns: Array<{ name: string }> } | undefined;
    expect(reference?.columns[0]?.name).toBe("device_id");
  });

  it("账号与周期起点各有索引（账号维度聚合查询 / 30 天清理）", () => {
    const names = getTableConfig(statsPeriods).indexes.map((entry) => entry.config.name);
    expect(names).toEqual(["stats_periods_account_start_idx", "stats_periods_start_idx"]);
  });

  it("不存原始日志与客户端标识（合规红线）", () => {
    const columns = Object.keys(statsPeriods).map((key) => key.toLowerCase());
    for (const banned of ["qname", "rawlog", "timestampsequence", "clientaddress", "devicename", "pattern"]) {
      expect(
        columns.some((column) => column.includes(banned)),
        banned,
      ).toBe(false);
    }
  });
});
