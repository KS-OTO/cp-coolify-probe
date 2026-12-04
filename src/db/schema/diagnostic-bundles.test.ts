/**
 * 诊断包台账 schema 单测（P3-03 / APP API-79）。
 *
 * 只断言「口径必须落到 DDL」的部分：幂等唯一索引、级联策略、状态默认值，
 * 以及包内容绝不进表（列名黑名单）。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { diagnosticBundles } from "./diagnostic-bundles";

describe("diagnostic_bundles schema", () => {
  it("表名与列集合固定", () => {
    const config = getTableConfig(diagnosticBundles);
    expect(config.name).toBe("diagnostic_bundles");
    expect(config.columns.map((column) => column.name)).toEqual([
      "id",
      "device_id",
      "account_id",
      "bundle_sha256",
      "size_bytes",
      "includes_logs",
      "bundle_version",
      "sensitive_scan_state",
      "scanner_version",
      "finding_count",
      "status",
      "storage_key",
      "created_at",
      "updated_at",
      "verified_at",
    ]);
    expect(config.columns.find((column) => column.name === "id")?.primary).toBe(true);
  });

  it("设备级联删除、账号置空", () => {
    const config = getTableConfig(diagnosticBundles);
    const foreignKeys = config.foreignKeys.map((key) => ({
      columns: key.reference().columns.map((column) => column.name),
      foreignColumns: key.reference().foreignColumns.map((column) => column.name),
      onDelete: key.onDelete,
    }));
    expect(foreignKeys).toEqual(
      expect.arrayContaining([
        { columns: ["device_id"], foreignColumns: ["device_id"], onDelete: "cascade" },
        { columns: ["account_id"], foreignColumns: ["id"], onDelete: "set null" },
      ]),
    );
  });

  it("幂等唯一索引为 (device_id, bundle_sha256)", () => {
    const config = getTableConfig(diagnosticBundles);
    const unique = config.indexes.find((entry) => entry.config.name === "diagnostic_bundles_device_digest_uidx");
    expect(unique).toBeDefined();
    expect(unique?.config.unique).toBe(true);
    const columns = unique?.config.columns.map((column) => {
      const name = "name" in column ? column.name : undefined;
      return name;
    });
    expect(columns).toEqual(["device_id", "bundle_sha256"]);
  });

  it("状态默认 awaiting_upload，命中数默认 0，日志标记默认 false", () => {
    const config = getTableConfig(diagnosticBundles);
    const defaults = Object.fromEntries(config.columns.map((column) => [column.name, column.default]));
    expect(defaults.status).toBe("awaiting_upload");
    expect(defaults.finding_count).toBe(0);
    expect(defaults.includes_logs).toBe(false);
  });

  it("包内容与策略正文不进表", () => {
    const names = getTableConfig(diagnosticBundles).columns.map((column) => column.name);
    for (const forbidden of ["payload", "content", "bytes", "entries", "rules", "pattern"]) {
      expect(names).not.toContain(forbidden);
    }
  });
});
