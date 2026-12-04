/**
 * 内部层 Schema：用户规则文件元数据（issue #110，分层：internal）。
 *
 * - 内容本体不入库：对象存 `document` scope（COS `dl-other-01` 私有读桶，
 *   dev 环境 local 驱动亦可），本表仅承载元数据与归属
 * - `id` 使用 Nano ID 21 字符（项目 ID 生成规则；需求文档原文的 uuid 语义
 *   以「不可遍历」为准，Nano ID 同样满足且对齐项目规范——v1.0.2 修订记录）
 * - `user_id` FK → users.id（服务端从 JWT 注入，永不采信客户端）
 * - `(user_id, name)` 唯一：同名即冲突（D-2：v1 同名上传直接 422，覆盖走 PUT）
 * - `(user_id, updated_at desc)` 索引：列表分页主查询
 */
import { relations } from "drizzle-orm";

import { bigint, index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { users } from "@/db/schema/users";

/**
 * 用户规则文件元数据表
 */
export const ruleFiles = pgTable(
  "rule_files",
  {
    /** 文件记录 ID（Nano ID 21，服务端生成） */
    id: text("id").primaryKey(),
    /** 归属用户（users.id；服务端从 JWT sub 映射注入） */
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 用户可读文件名（服务端清洗；≤128 字符） */
    name: text("name").notNull(),
    /** 存储对象键：rule-data/{userId}/{fileId}/v{version}.jsonl */
    objectKey: text("object_key").notNull(),
    /** 当前版本（覆盖自增，v1 不保留历史版本） */
    version: integer("version").notNull().default(1),
    /** 字节大小（≤5MB） */
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    /** 行数（≤10000） */
    lineCount: integer("line_count").notNull(),
    /** 内容指纹 sha256（hex 64；幂等判定 + 完整性展示） */
    sha256: text("sha256").notNull(),
    /** 最近写入设备标识（X-Device-Id，可选归因） */
    lastDeviceId: text("last_device_id"),
    /** 创建时间 */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 更新时间（覆盖刷新） */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("rule_files_user_updated_idx").on(table.userId, table.updatedAt.desc()),
    uniqueIndex("rule_files_user_name_unique").on(table.userId, table.name),
  ],
);

/**
 * rule_files ↔ users 关系（详情页/联查用）。
 */
export const ruleFilesRelations = relations(ruleFiles, ({ one }) => ({
  user: one(users, { fields: [ruleFiles.userId], references: [users.id] }),
}));
