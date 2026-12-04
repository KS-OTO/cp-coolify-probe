/**
 * `stats_purge_jobs` schema 单测（P3-02）：列、外键、唯一索引与删除语义字段。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { statsPurgeJobs } from "@/db/schema/stats-purge";

describe("stats_purge_jobs 表", () => {
  it("表名与列集合", () => {
    const config = getTableConfig(statsPurgeJobs);
    expect(config.name).toBe("stats_purge_jobs");
    expect(
      config.columns
        .map((column) => column.name)
        .filter((name) => name !== "enable_rls")
        .toSorted(),
    ).toEqual([
      "account_id",
      "created_at",
      "day",
      "deleted_buckets",
      "device_id",
      "effective_at",
      "owner_key",
      "purge_job_id",
      "scope",
      "status",
      "tz_offset_minutes",
      "updated_at",
    ]);
  });

  it("主键为 purge_job_id，account_id 可为空（匿名设备）", () => {
    const config = getTableConfig(statsPurgeJobs);
    const primary = config.columns.filter((column) => column.primary);
    expect(primary.map((column) => column.name)).toEqual(["purge_job_id"]);
    const account = config.columns.find((column) => column.name === "account_id");
    expect(account?.notNull).toBe(false);
    expect(config.columns.find((column) => column.name === "owner_key")?.notNull).toBe(true);
  });

  it("外键级联删除（账号 / 设备）", () => {
    const config = getTableConfig(statsPurgeJobs);
    const targets = config.foreignKeys
      .map((fk) => {
        const reference = fk.reference() as { columns: { name: string }[]; foreignTable: unknown };
        const foreign = reference.foreignTable as never;
        return {
          column: reference.columns[0]?.name,
          table: getTableConfig(foreign).name,
          onDelete: fk.onDelete,
        };
      })
      .toSorted((left, right) => String(left.column).localeCompare(String(right.column)));
    expect(targets).toEqual([
      { column: "account_id", table: "users", onDelete: "cascade" },
      { column: "device_id", table: "devices", onDelete: "cascade" },
    ]);
  });
  it("唯一索引覆盖幂等键四段（owner/scope/device/day）", () => {
    const config = getTableConfig(statsPurgeJobs);
    expect(config.uniqueConstraints.length).toBe(0);
    const unique = config.indexes.find((idx) => idx.config.unique);
    expect(unique?.config.name).toBe("stats_purge_jobs_scope_uidx");
    const columns = unique === undefined ? [] : (unique.config.columns as unknown[]);
    expect(columns.length).toBe(4);
  });
  it("不含明细字段（只存任务元数据）", () => {
    const config = getTableConfig(statsPurgeJobs);
    const names = config.columns.map((column) => column.name);
    for (const forbidden of ["top_domains", "top_ips", "p50_hist", "dimensions", "payload"]) {
      expect(names).not.toContain(forbidden);
    }
  });
});
