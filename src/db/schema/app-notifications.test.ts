/**
 * 通知台账 schema 单测（P3-04 / APP API-36、API-37）。
 *
 * 只断言「口径必须落到 DDL」的部分：列集合、账号/设备双向级联缺席策略、
 * 未读默认值与查询索引。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { appNotifications } from "./app-notifications";

describe("app_notifications schema", () => {
  it("表名与列集合固定", () => {
    const config = getTableConfig(appNotifications);
    expect(config.name).toBe("app_notifications");
    expect(config.columns.map((column) => column.name)).toEqual([
      "id",
      "account_id",
      "device_id",
      "kind",
      "title_key",
      "body_key",
      "deep_link",
      "read",
      "read_at",
      "source",
      "severity",
      "related_entity_id",
      "created_at",
      "expires_at",
    ]);
    // 分区表主键必须含分区键（`created_at`），故为复合主键
    expect(config.primaryKeys.map((key) => key.getName())).toEqual(["app_notifications_pkey"]);
    expect(config.primaryKeys[0]?.columns.map((column) => column.name)).toEqual(["id", "created_at"]);
  });

  it("账号与设备均级联删除（孤儿通知不留）", () => {
    const config = getTableConfig(appNotifications);
    const foreignKeys = config.foreignKeys.map((key) => ({
      columns: key.reference().columns.map((column) => column.name),
      onDelete: key.onDelete,
    }));
    expect(foreignKeys).toEqual([
      { columns: ["account_id"], onDelete: "cascade" },
      { columns: ["device_id"], onDelete: "cascade" },
    ]);
  });

  it("默认值：未读、云来源、信息级", () => {
    const config = getTableConfig(appNotifications);
    const column = (name: string) => config.columns.find((item) => item.name === name);
    expect(column("read")?.default).toBe(false);
    expect(column("read")?.notNull).toBe(true);
    expect(column("source")?.default).toBe("cloud");
    expect(column("severity")?.default).toBe("info");
    expect(column("device_id")?.notNull).toBe(false);
    expect(column("expires_at")?.notNull).toBe(true);
  });

  it("账号/设备各一条时间索引（游标翻页用）", () => {
    const config = getTableConfig(appNotifications);
    expect(config.indexes.map((entry) => entry.config.name).toSorted()).toEqual([
      "app_notifications_account_created_idx",
      "app_notifications_device_created_idx",
    ]);
  });
});
