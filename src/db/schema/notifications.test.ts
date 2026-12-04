/**
 * 通知表 schema 测试（src/db/schema/notifications.ts）
 *
 * - 表导出、类型枚举（system/security/todo）
 * - 列完整性与默认值（未读）
 */
import { describe, it, expect } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { notifications, notificationTypeValues } from "./notifications";
import type { NewNotification, Notification, NotificationType } from "./notifications";

describe("通知表 schema (src/db/schema/notifications.ts)", () => {
  it("导出 notifications 表定义", () => {
    expect(notifications).toBeDefined();
    expect(typeof notifications).toBe("object");
  });

  it("通知类型枚举为 system/security/todo", () => {
    expect(notificationTypeValues).toEqual(["system", "security", "todo"]);
  });

  it("类型导出可被引用", () => {
    const row = null as unknown as Notification;
    const insert = null as unknown as NewNotification;
    const type: NotificationType = "security";
    expect(row).toBeNull();
    expect(insert).toBeNull();
    expect(type).toBe("security");
  });

  it("包含完整列：id/userId/type/title/content/link/isRead/createdAt", () => {
    const columns = Object.keys(notifications);
    for (const col of ["id", "userId", "type", "title", "content", "link", "isRead", "createdAt"]) {
      expect(columns, `缺少 ${col}`).toContain(col);
    }
  });

  it("isRead 默认值为 false（未读）", () => {
    expect(notifications.isRead.config.default).toBe(false);
  });

  it("type 默认值为 system", () => {
    expect(notifications.type.config.default).toBe("system");
  });
});

/** DDL 配置：getTableConfig 实例化列外键回调与额外配置回调（索引）。 */
const notificationsConfig = getTableConfig(notifications);

describe("通知表 DDL 形状（索引 / 外键）", () => {
  it("userId 与 (userId,isRead) 双索引：列表 / 未读角标各自走索引", () => {
    expect(notificationsConfig.indexes).toHaveLength(2);
    const columnsOf = (index: (typeof notificationsConfig.indexes)[number]) =>
      index.config.columns.map((column) => ("name" in column ? column.name : undefined));
    const byName = new Map(notificationsConfig.indexes.map((index) => [index.config.name, index]));
    expect(columnsOf(byName.get("notifications_user_id_idx")!)).toEqual(["user_id"]);
    expect(columnsOf(byName.get("notifications_user_unread_idx")!)).toEqual(["user_id", "is_read"]);
    for (const index of notificationsConfig.indexes) {
      expect(index.config.unique).toBe(false);
    }
  });

  it("userId 外键指向 users.id 且随用户删除级联清理", () => {
    const fk = notificationsConfig.foreignKeys[0];
    expect(fk.reference().columns.map((column) => column.name)).toEqual(["user_id"]);
    expect(fk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("users");
    expect(fk.reference().foreignColumns.map((column) => column.name)).toEqual(["id"]);
    expect(fk.onDelete).toBe("cascade");
  });
});
