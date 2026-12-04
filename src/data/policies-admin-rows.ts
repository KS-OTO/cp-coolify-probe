/**
 * 管理面策略集读模型的行归一（驱动无关）。
 *
 * `postgres.js` 简单查询协议把 `timestamptz` 以 PG 文本返回、扩展协议返回
 * `Date`、`json_agg` 可能返回字符串；契约（`z.iso.datetime()`）与游标只接受
 * ISO 串，故在此收口。拆成独立模块是 `policies-admin.ts` 触到 500 行上限。
 */
import { rowOf } from "@/db/rows";
import { toIsoTimestamp } from "@/lib/timestamp";

import type {
  AdminApplyReceiptRow,
  AdminNetworkPolicy,
  AdminPolicyDeviceSummary,
  AdminPolicyEntryRow,
} from "./policies-admin";

/** 网络策略原始行（`updatedAt` 形态由驱动决定）。 */
export type RawNetworkPolicy = Omit<AdminNetworkPolicy, "updatedAt"> & { updatedAt: unknown };

/** 应用回执原始行（`appliedAt` 形态由驱动决定）。 */
export type RawApplyReceipt = Omit<AdminApplyReceiptRow, "appliedAt"> & { appliedAt: unknown };

/**
 * 归一化 `json_agg` 结果（postgres 驱动可能返回字符串）。
 *
 * @param raw - 原始聚合值
 * @returns 设备摘要数组
 */
export function normalizeDevices(raw: unknown): AdminPolicyDeviceSummary[] {
  const parsed: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!Array.isArray(parsed)) return [];

  return parsed.map((item: unknown) => {
    const row = rowOf<Omit<AdminPolicyDeviceSummary, "lastSeenAt"> & { lastSeenAt: unknown }>(item);

    return {
      deviceId: row.deviceId,
      name: row.name,
      role: row.role,
      status: row.status,
      lastSeenAt: toIsoTimestamp(row.lastSeenAt),
    };
  });
}

/**
 * 归一策略条目行时间戳（驱动返回 `Date` 或 PG 文本）。
 *
 * @param row - 驱动原始行
 * @returns 契约行（时间戳为 ISO 串）
 */
export function normalizeEntryRow(row: AdminPolicyEntryRow): AdminPolicyEntryRow {
  return {
    ...row,
    deletedAt: toIsoTimestamp(row.deletedAt),
    updatedAt: toIsoTimestamp(row.updatedAt) ?? "",
  };
}

/**
 * 归一网络策略行的更新时间。
 *
 * @param row - 驱动原始行
 * @returns 契约行
 */
export function normalizeNetworkPolicy(row: RawNetworkPolicy): AdminNetworkPolicy {
  return { ...row, updatedAt: toIsoTimestamp(row.updatedAt) ?? "" };
}

/**
 * 归一应用回执行的应用时间。
 *
 * @param row - 驱动原始行
 * @returns 契约行
 */
export function normalizeReceipt(row: RawApplyReceipt): AdminApplyReceiptRow {
  return { ...row, appliedAt: toIsoTimestamp(row.appliedAt) ?? "" };
}
