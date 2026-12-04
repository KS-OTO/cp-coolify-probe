/**
 * 诊断包台账（`diagnostic_bundles`，P3-03 / APP API-79）。
 *
 * 口径（`06_更新_反馈_诊断_社区.md:186-231`）：
 * - 幂等键 `deviceId+bundleSha256`，窗口 7 天：同设备同摘要复用同一 `uploadId`；
 * - 包内容不进表：只存存储键与核验结果（`status`），摘要仅用于去重；
 * - 状态机 `awaiting_upload → available | rejected`（`expired` 由保留策略清理）。
 */
import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { devices } from "@/db/schema/devices";
import { users } from "@/db/schema/users";

/**
 * 诊断包记录。
 *
 * @remarks
 * - `device_id` 级联删除：设备台账清除时诊断包一并消失；
 * - `account_id` 置空（`set null`）：账号注销不牵连设备侧排障数据；
 * - `storage_key` 是对象存储键（`diagnostics/{deviceId}/{uploadId}.zip`）。
 */
export const diagnosticBundles = pgTable(
  "diagnostic_bundles",
  {
    /** 对外 `uploadId`（`diag_` 前缀） */
    id: text("id").primaryKey(),
    /** 上传设备（令牌主体） */
    deviceId: text("device_id")
      .notNull()
      .references(() => devices.deviceId, { onDelete: "cascade" }),
    /** 归属账号（游客设备为空） */
    accountId: text("account_id").references(() => users.id, { onDelete: "set null" }),
    /** 本地包摘要（64 位小写十六进制，仅用于去重） */
    bundleSha256: text("bundle_sha256").notNull(),
    /** 声明字节数 */
    sizeBytes: integer("size_bytes").notNull(),
    /** 是否含本地日志 */
    includesLogs: boolean("includes_logs").notNull().default(false),
    /** 包格式版本（可空） */
    bundleVersion: text("bundle_version"),
    /** 端侧自检状态（`passed` / `skipped` / `unavailable`） */
    sensitiveScanState: text("sensitive_scan_state").notNull(),
    /** 端侧扫描器版本 */
    scannerVersion: text("scanner_version").notNull(),
    /** 端侧命中数量 */
    findingCount: integer("finding_count").notNull().default(0),
    /** 生命周期状态 */
    status: text("status").notNull().default("awaiting_upload"),
    /** 对象键 */
    storageKey: text("storage_key").notNull(),
    /** 创建时间（幂等窗口起点） */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 最近更新时间 */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** 完整性核验通过时间 */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("diagnostic_bundles_device_digest_uidx").on(table.deviceId, table.bundleSha256),
    index("diagnostic_bundles_device_created_idx").on(table.deviceId, table.createdAt),
  ],
);
