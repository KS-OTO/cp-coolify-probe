/**
 * 反馈台账 schema 单测（P3-04 / APP API-48）。
 *
 * 只断言「口径必须落到 DDL」的部分：列集合、幂等唯一索引、
 * 设备级联删除与账号/诊断包置空策略。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { appFeedback } from "./app-feedback";

describe("app_feedback schema", () => {
  it("表名与列集合固定", () => {
    const config = getTableConfig(appFeedback);
    expect(config.name).toBe("app_feedback");
    expect(config.columns.map((column) => column.name)).toEqual([
      "id",
      "device_id",
      "account_id",
      "client_feedback_id",
      "category",
      "content",
      "contact_email",
      "page",
      "include_diagnostics",
      "diagnostic_bundle_id",
      "trace_id",
      "app_version",
      "os",
      "locale",
      "status",
      "created_at",
    ]);
    expect(config.columns.find((column) => column.name === "id")?.primary).toBe(true);
  });

  it("幂等唯一索引落在 (device_id, client_feedback_id)", () => {
    const config = getTableConfig(appFeedback);
    const unique = config.indexes.filter((entry) => entry.config.unique);
    expect(unique).toHaveLength(1);
    expect(unique[0]?.config.name).toBe("app_feedback_device_client_uidx");
    expect(unique[0]?.config.columns.map((column) => (column as { name: string }).name)).toEqual([
      "device_id",
      "client_feedback_id",
    ]);
  });

  it("设备级联删除、账号与诊断包置空", () => {
    const config = getTableConfig(appFeedback);
    const foreignKeys = config.foreignKeys.map((key) => ({
      columns: key.reference().columns.map((column) => column.name),
      onDelete: key.onDelete,
    }));
    expect(foreignKeys).toEqual([
      { columns: ["device_id"], onDelete: "cascade" },
      { columns: ["account_id"], onDelete: "set null" },
      { columns: ["diagnostic_bundle_id"], onDelete: "set null" },
    ]);
  });

  it("默认值：不附诊断、状态 received", () => {
    const config = getTableConfig(appFeedback);
    const column = (name: string) => config.columns.find((item) => item.name === name);
    expect(column("include_diagnostics")?.default).toBe(false);
    expect(column("status")?.default).toBe("received");
    expect(column("account_id")?.notNull).toBe(false);
    expect(column("content")?.notNull).toBe(true);
  });
});
