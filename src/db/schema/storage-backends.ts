/**
 * 对象存储配置表（issue #179：DB 驱动存储路由）。
 *
 * - `storage_backends`：S3 兼容后端配置；密钥列只存 AES-256-GCM 密文
 * - `storage_scope_routes`：scope → 后端绑定；未绑定 scope 回落 local 驱动
 * - 总开关 `storage.enabled` 存放在 `system_settings`，不单独建表
 *
 * @remarks 迁移由 `bun run db:generate` 生成；列/索引变更须与迁移成对演进。
 */
import { sql } from "drizzle-orm";

import { boolean, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/** 支持的对象存储平台标识（与 `src/lib/storage/provider-presets.ts` 同源） */
export const storageProviderValues = ["tencent-cos", "aliyun-oss", "s3-compatible"] as const;
export type StorageProvider = (typeof storageProviderValues)[number];

/** 桶寻址方式（auto 按 endpoint 主机名推断） */
export const storageAddressingValues = ["auto", "virtual-hosted", "path"] as const;
export type StorageAddressing = (typeof storageAddressingValues)[number];

/** 连通性测试结果（null 表示尚未测试） */
export const storageTestStatusValues = ["success", "failure"] as const;
export type StorageTestStatus = (typeof storageTestStatusValues)[number];

/** 可绑定后端的 scope 白名单（与 SCOPE_CATALOG 中已接入消费的 scope 对齐） */
export const storageRoutableScopeValues = [
  "site-logo",
  "avatar",
  "document",
  "diagnostics",
] as const;
export type StorageRoutableScope = (typeof storageRoutableScopeValues)[number];

/** 由 TS 常量生成 SQL IN 列表，避免第二份白名单 */
function sqlInList(values: readonly string[]) {
  return sql.join(
    values.map((value) => sql.raw(`'${value}'`)),
    sql`, `,
  );
}

const providerInList = sqlInList(storageProviderValues);
const addressingInList = sqlInList(storageAddressingValues);
const testStatusInList = sqlInList(storageTestStatusValues);
const routableScopeInList = sqlInList(storageRoutableScopeValues);

/**
 * 存储后端配置表。
 *
 * 唯一约束：`name` 展示名唯一、`endpoint + bucket` 物理目标唯一（防重复配置）。
 */
export const storageBackends = pgTable(
  "storage_backends",
  {
    id: text("id").primaryKey(),
    /** 展示名（管理端可读） */
    name: text("name").notNull(),
    /** 平台标识（tencent-cos / aliyun-oss / s3-compatible） */
    provider: text("provider", { enum: storageProviderValues }).notNull(),
    /** 规范化 endpoint（含协议、无尾斜杠；预设平台由 bucket+region 推导） */
    endpoint: text("endpoint").notNull(),
    /** 区域（SigV4 scope 与预设 endpoint 生成依据） */
    region: text("region").notNull(),
    /** 存储桶名 */
    bucket: text("bucket").notNull(),
    /** AccessKey ID（可回传管理端） */
    accessKeyId: text("access_key_id").notNull(),
    /** AccessKey Secret 密文（AES-256-GCM，context=storage-backend:<id>:secret） */
    secretEncrypted: text("secret_encrypted").notNull(),
    /** 公开访问基址（CDN/自定义域名；null 时按 endpoint 推导） */
    publicBaseUrl: text("public_base_url"),
    /** 桶寻址方式 */
    addressing: text("addressing", { enum: storageAddressingValues }).notNull().default("auto"),
    /** 是否可用（停用的后端不可被路由；路由到停用后端 fail-closed） */
    enabled: boolean("enabled").notNull().default(true),
    /**
     * 是否允许公开读（对象级 public-read ACL）。
     *
     * 头像/站点 Logo 等 public scope 依赖该能力；私有桶必须保持 false。
     * 置 true 仅表示「后端声明可公开读」，桶本身仍须允许公共读
     * （OSS 需关闭「阻止公共访问」），连接测试会实际验证直链。
     */
    publicRead: boolean("public_read").notNull().default(false),
    /** 最近连通性测试结果 */
    lastTestStatus: text("last_test_status", { enum: storageTestStatusValues }),
    /** 最近连通性测试消息（脱敏，不含密钥） */
    lastTestMessage: text("last_test_message"),
    /** 最近连通性测试时间 */
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("storage_backends_name_uq").on(table.name),
    uniqueIndex("storage_backends_target_uq").on(table.endpoint, table.bucket),
    index("storage_backends_provider_idx").on(table.provider),
    index("storage_backends_enabled_idx").on(table.enabled),
    check("storage_backends_provider_allowed", sql`${table.provider} IN (${providerInList})`),
    check("storage_backends_addressing_allowed", sql`${table.addressing} IN (${addressingInList})`),
    check(
      "storage_backends_test_status_allowed",
      sql`${table.lastTestStatus} IS NULL OR ${table.lastTestStatus} IN (${testStatusInList})`,
    ),
    check("storage_backends_name_length", sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    check(
      "storage_backends_endpoint_length",
      sql`char_length(${table.endpoint}) BETWEEN 1 AND 512`,
    ),
    check("storage_backends_region_length", sql`char_length(${table.region}) BETWEEN 1 AND 64`),
    check("storage_backends_bucket_length", sql`char_length(${table.bucket}) BETWEEN 1 AND 128`),
    check(
      "storage_backends_access_key_id_length",
      sql`char_length(${table.accessKeyId}) BETWEEN 1 AND 256`,
    ),
    check(
      "storage_backends_secret_ciphertext_length",
      sql`char_length(${table.secretEncrypted}) BETWEEN 1 AND 4096`,
    ),
    check(
      "storage_backends_public_base_url_length",
      sql`${table.publicBaseUrl} IS NULL OR char_length(${table.publicBaseUrl}) BETWEEN 1 AND 512`,
    ),
    check(
      "storage_backends_test_message_length",
      sql`${table.lastTestMessage} IS NULL OR char_length(${table.lastTestMessage}) <= 500`,
    ),
  ],
);

/**
 * scope → 后端绑定表。
 *
 * 主键为 `scope`（单一绑定）；`backend_id` 删除限制（restrict）：被路由引用的
 * 后端必须先解绑才能删除，避免运行期悬空路由。
 */
export const storageScopeRoutes = pgTable(
  "storage_scope_routes",
  {
    /** 可路由 scope（白名单） */
    scope: text("scope", { enum: storageRoutableScopeValues }).primaryKey(),
    /** 绑定的后端 ID */
    backendId: text("backend_id")
      .notNull()
      .references(() => storageBackends.id, { onDelete: "restrict" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("storage_scope_routes_backend_idx").on(table.backendId),
    check("storage_scope_routes_scope_allowed", sql`${table.scope} IN (${routableScopeInList})`),
  ],
);

/** storageBackends 查询行类型 */
export type StorageBackendRow = typeof storageBackends.$inferSelect;
/** storageBackends 插入行类型 */
export type StorageBackendInsert = typeof storageBackends.$inferInsert;
/** storageScopeRoutes 查询行类型 */
export type StorageScopeRouteRow = typeof storageScopeRoutes.$inferSelect;
