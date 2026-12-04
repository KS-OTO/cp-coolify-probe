/**
 * 诊断包数据访问（P3-03 / APP API-79）。
 *
 * 与其它域一致：业务函数接受 `client`（事务）以便与审计/幂等同事务。
 */
import "server-only";
import { and, eq, gte } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { asEnum } from "@/db/rows";
import { diagnosticBundles } from "@/db/schema/diagnostic-bundles";
import {
  DIAGNOSTIC_BUNDLE_STATUSES,
  type DiagnosticBundleStatus,
} from "@/lib/contract/diagnostics";

/** 诊断包记录（业务视图） */
export interface DiagnosticBundleRecord {
  /** `uploadId` */
  id: string;
  /** 设备 */
  deviceId: string;
  /** 归属账号 */
  accountId: string | null;
  /** 摘要 */
  bundleSha256: string;
  /** 声明字节数 */
  sizeBytes: number;
  /** 是否含日志 */
  includesLogs: boolean;
  /** 包格式版本 */
  bundleVersion: string | null;
  /** 自检状态 */
  sensitiveScanState: string;
  /** 扫描器版本 */
  scannerVersion: string;
  /** 命中数量 */
  findingCount: number;
  /** 生命周期状态 */
  status: DiagnosticBundleStatus;
  /** 对象键 */
  storageKey: string;
  /** 创建时间 */
  createdAt: Date;
  /** 核验通过时间 */
  verifiedAt: Date | null;
}

/** 创建输入 */
export interface CreateDiagnosticBundleInput {
  /** `diag_` 前缀标识 */
  id: string;
  /** 设备 */
  deviceId: string;
  /** 归属账号 */
  accountId: string | null;
  /** 摘要 */
  bundleSha256: string;
  /** 声明字节数 */
  sizeBytes: number;
  /** 是否含日志 */
  includesLogs: boolean;
  /** 包格式版本 */
  bundleVersion: string | null;
  /** 自检状态 */
  sensitiveScanState: string;
  /** 扫描器版本 */
  scannerVersion: string;
  /** 命中数量 */
  findingCount: number;
  /** 对象键 */
  storageKey: string;
  /** 创建时间 */
  now: Date;
  /** 事务 */
  client?: DbClient;
}

/** 读列投影（避免把整表映到业务类型之外） */
const bundleColumns = {
  id: diagnosticBundles.id,
  deviceId: diagnosticBundles.deviceId,
  accountId: diagnosticBundles.accountId,
  bundleSha256: diagnosticBundles.bundleSha256,
  sizeBytes: diagnosticBundles.sizeBytes,
  includesLogs: diagnosticBundles.includesLogs,
  bundleVersion: diagnosticBundles.bundleVersion,
  sensitiveScanState: diagnosticBundles.sensitiveScanState,
  scannerVersion: diagnosticBundles.scannerVersion,
  findingCount: diagnosticBundles.findingCount,
  status: diagnosticBundles.status,
  storageKey: diagnosticBundles.storageKey,
  createdAt: diagnosticBundles.createdAt,
  verifiedAt: diagnosticBundles.verifiedAt,
} as const;

/**
 * 按标识读取诊断包（反馈域校验 `diagnosticBundleId` 归属用）。
 *
 * @param input - 诊断包标识 + 可选设备过滤
 * @returns 记录或 null
 */
export async function readDiagnosticBundle(input: {
  id: string;
  deviceId?: string;
  client?: DbClient;
}): Promise<DiagnosticBundleRecord | null> {
  const conditions = [eq(diagnosticBundles.id, input.id)];
  if (input.deviceId !== undefined) conditions.push(eq(diagnosticBundles.deviceId, input.deviceId));
  const rows = await resolveClient(input.client)
    .select(bundleColumns)
    .from(diagnosticBundles)
    .where(and(...conditions))
    .limit(1);
  const row = rows[0];
  return row === undefined
    ? null
    : { ...row, status: asEnum(row.status, DIAGNOSTIC_BUNDLE_STATUSES, "awaiting_upload") };
}

/**
 * 按幂等键读取诊断包（窗口内才命中）。
 *
 * @param input - 设备 + 摘要 + 窗口起点
 * @returns 记录或 null
 */
export async function findDiagnosticBundle(input: {
  deviceId: string;
  bundleSha256: string;
  since: Date;
  client?: DbClient;
}): Promise<DiagnosticBundleRecord | null> {
  const client = resolveClient(input.client);
  const rows = await client
    .select(bundleColumns)
    .from(diagnosticBundles)
    .where(
      and(
        eq(diagnosticBundles.deviceId, input.deviceId),
        eq(diagnosticBundles.bundleSha256, input.bundleSha256),
        gte(diagnosticBundles.createdAt, input.since),
      ),
    )
    .limit(1);
  const row = rows[0];
  return row === undefined
    ? null
    : { ...row, status: asEnum(row.status, DIAGNOSTIC_BUNDLE_STATUSES, "awaiting_upload") };
}

/**
 * 新建诊断包记录（状态恒 `awaiting_upload`）。
 *
 * @param input - 建包输入
 * @returns 新建记录
 */
export async function createDiagnosticBundle(
  input: CreateDiagnosticBundleInput,
): Promise<DiagnosticBundleRecord> {
  const client = resolveClient(input.client);
  await client.insert(diagnosticBundles).values({
    id: input.id,
    deviceId: input.deviceId,
    accountId: input.accountId,
    bundleSha256: input.bundleSha256,
    sizeBytes: input.sizeBytes,
    includesLogs: input.includesLogs,
    bundleVersion: input.bundleVersion,
    sensitiveScanState: input.sensitiveScanState,
    scannerVersion: input.scannerVersion,
    findingCount: input.findingCount,
    status: "awaiting_upload",
    storageKey: input.storageKey,
    createdAt: input.now,
    updatedAt: input.now,
    verifiedAt: null,
  });

  return {
    id: input.id,
    deviceId: input.deviceId,
    accountId: input.accountId,
    bundleSha256: input.bundleSha256,
    sizeBytes: input.sizeBytes,
    includesLogs: input.includesLogs,
    bundleVersion: input.bundleVersion,
    sensitiveScanState: input.sensitiveScanState,
    scannerVersion: input.scannerVersion,
    findingCount: input.findingCount,
    status: "awaiting_upload",
    storageKey: input.storageKey,
    createdAt: input.now,
    verifiedAt: null,
  };
}

/**
 * 迁移诊断包状态（核验结果落库）。
 *
 * @param input - 目标状态与时间
 */
export async function markDiagnosticBundle(input: {
  id: string;
  status: DiagnosticBundleStatus;
  now: Date;
  client?: DbClient;
}): Promise<void> {
  const client = resolveClient(input.client);
  await client
    .update(diagnosticBundles)
    .set({
      status: input.status,
      updatedAt: input.now,
      ...(input.status === "available" ? { verifiedAt: input.now } : {}),
    })
    .where(eq(diagnosticBundles.id, input.id));
}
