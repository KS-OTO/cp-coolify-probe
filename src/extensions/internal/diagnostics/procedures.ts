/**
 * 诊断域处理器（P3-03：APP API-79 诊断包上传）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md` §3（`:186-231`）。
 *
 * 纪律：
 * - 通道默认关闭：关闭时**在读请求体前**直接 404 `EC-89`（不接受 501 语义）；
 * - `deviceId` 取自设备令牌，不接受载荷指定，任何角色不得为他人上传；
 * - 包内容不进 JSON：只回 S3 POST policy，包体由存储端 `content-length-range` 强制；
 * - 幂等键 `deviceId+bundleSha256`、窗口 7 天：回放时同步核验对象（大小 + sha256），
 *   不符即删对象、标记 `rejected` 并回 `EC-76`；
 * - 审计只记元数据（体积、是否含日志、状态），不记摘要原值与包内容。
 */
import { ORPCError, implement } from "@orpc/server";

import {
  createDiagnosticBundle,
  findDiagnosticBundle,
  markDiagnosticBundle,
  type DiagnosticBundleRecord,
} from "@/data/diagnostic-bundles";
import { readBooleanFeatureFlags } from "@/data/feature-flags";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import {
  DIAGNOSTICS_IDEMPOTENCY_TTL_MS,
  DIAGNOSTICS_RATE_LIMIT_MAX,
  DIAGNOSTICS_RATE_WINDOW_MS,
  DIAGNOSTICS_STORAGE_TTL_SECONDS,
  DIAGNOSTICS_UPLOAD_TTL_SECONDS,
  resolveDiagnosticsMaxBytes,
  validateDiagnosticsRequest,
  type DiagnosticsRequest,
  type DiagnosticsViolation,
} from "@/lib/contract/diagnostics";
import { prefixedId } from "@/lib/contract/id";
import { createSlidingWindowLimiter, RateLimitExceeded } from "@/lib/contract/rate-limit";
import { readStoredObject } from "@/lib/storage/object-read";
import { resolveScopeDriver } from "@/lib/storage/registry";
import type { StorageDriver } from "@/lib/storage/types";
import type { Context } from "@/server/context";

import { deviceAuthMiddleware, type DeviceAuthOutContext } from "../devices/middleware";
import {
  DIAGNOSTICS_ERROR_CODES,
  diagnosticsContract,
  diagnosticsErrors,
  type DiagnosticsUploadResponse,
} from "./contracts";

/** 设备通道收窄后的上下文 */
type DiagnosticsContext = Context & DeviceAuthOutContext;

/** 运行时开关（库键点分 → APP 驼峰 `diagnosticsUploadEnabled`） */
const UPLOAD_FLAG_KEY = "diagnosticsUploadEnabled";

/** 上传频控桶（1 次/分钟/设备） */
const UPLOAD_LIMIT = createSlidingWindowLimiter({
  limit: DIAGNOSTICS_RATE_LIMIT_MAX,
  windowMs: DIAGNOSTICS_RATE_WINDOW_MS,
});

/** 清空频控桶（仅测试） */
export function resetDiagnosticsRateLimits(): void {
  UPLOAD_LIMIT.reset?.();
}

/** 构造域错误 */
function domainError(
  code: string,
  message: string,
  data: Record<string, unknown> = {},
): ORPCError<string, Record<string, unknown>> {
  return new ORPCError(code, { message, data });
}

/** 通道关闭（404 `EC-89`，在读体前抛出） */
function disabled(): ORPCError<string, Record<string, unknown>> {
  return domainError(
    DIAGNOSTICS_ERROR_CODES.disabled,
    diagnosticsErrors[DIAGNOSTICS_ERROR_CODES.disabled].message,
    { uploadEnabled: false, shareOnly: true },
  );
}

/** 存储不可用（503 `EC-901`） */
function storageUnavailable(): ORPCError<string, Record<string, unknown>> {
  return domainError(
    DIAGNOSTICS_ERROR_CODES.unavailable,
    diagnosticsErrors[DIAGNOSTICS_ERROR_CODES.unavailable].message,
    { reason: "storage_unavailable" },
  );
}

/** 频控 */
function takeRateLimit(deviceId: string, resHeaders: Headers | undefined): void {
  try {
    UPLOAD_LIMIT.take(deviceId);
  } catch (error) {
    if (!(error instanceof RateLimitExceeded)) throw error;
    resHeaders?.set("retry-after", String(error.retryAfter));
    throw domainError(
      DIAGNOSTICS_ERROR_CODES.rateLimited,
      diagnosticsErrors[DIAGNOSTICS_ERROR_CODES.rateLimited].message,
      { code: "DIAGNOSTICS_UPLOAD_RATE_LIMITED", retryAfter: error.retryAfter },
    );
  }
}

/** 校验失败 → 目录错误码 */
function violationError(
  violation: DiagnosticsViolation,
): ORPCError<string, Record<string, unknown>> {
  const message = diagnosticsErrors[violation.code].message;
  return domainError(violation.code, message, {
    field: violation.field,
    reason: violation.reason,
    ...violation.data,
  });
}

/**
 * 完整性核验失败（`#64` 一码一状态：`409 EC-904`，不再并入体积超界的 413 `EC-76`）。
 *
 * @returns 409 域错误
 */
function integrityError(): ORPCError<string, Record<string, unknown>> {
  return domainError(
    DIAGNOSTICS_ERROR_CODES.integrityFailed,
    diagnosticsErrors[DIAGNOSTICS_ERROR_CODES.integrityFailed].message,
    { reason: "integrity_failed" },
  );
}

/**
 * 读开关：库内缺键或读取失败一律视为关闭（默认关闭，失败也不放开）。
 *
 * @returns 是否允许上传
 */
export async function diagnosticsUploadEnabled(): Promise<boolean> {
  try {
    const flags = await readBooleanFeatureFlags();
    return flags[UPLOAD_FLAG_KEY] === true;
  } catch {
    return false;
  }
}

/** 存储驱动（诊断包 scope；每次按当前 DB 路由解析） */
async function driver(): Promise<StorageDriver> {
  return resolveScopeDriver("diagnostics");
}

/** 对象键（`diagnostics/{deviceId}/{uploadId}.zip`） */
function storageKeyOf(deviceId: string, uploadId: string): string {
  return `diagnostics/${deviceId}/${uploadId}.zip`;
}

/** sha256（十六进制小写） */
function sha256Of(bytes: Uint8Array): string {
  return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

/**
 * 核验已上传对象与声明的字节数/摘要是否一致。
 *
 * @param store - 存储驱动
 * @param record - 诊断包记录
 * @returns 核验通过 → true
 */
async function verifyObject(
  store: StorageDriver,
  record: DiagnosticBundleRecord,
): Promise<boolean> {
  const bytes = await readStoredObject(store, record.storageKey);
  if (bytes === null) return false;
  if (bytes.byteLength !== record.sizeBytes) return false;
  return sha256Of(bytes) === record.bundleSha256;
}

/** 删对象（失败不阻断错误返回） */
async function dropObject(store: StorageDriver, key: string): Promise<void> {
  try {
    await store.deleteObject(key);
  } catch {
    // 删除失败留待运维清理；对端只关心 `rejected`
  }
}

/** 响应里的告警（`skipped` + 含日志 = `scan_skipped`） */
function warningsOf(record: DiagnosticBundleRecord): string[] | undefined {
  return record.sensitiveScanState === "skipped" && record.includesLogs
    ? ["scan_skipped"]
    : undefined;
}

/** 只读下载 URL（仅 `available` 时给，24 小时） */
function storageUrlOf(store: StorageDriver, record: DiagnosticBundleRecord): string | null {
  if (record.status !== "available") return null;
  try {
    return store.presignGet(record.storageKey, DIAGNOSTICS_STORAGE_TTL_SECONDS);
  } catch {
    return null;
  }
}

/** 回放响应（已有记录） */
function presentExisting(
  store: StorageDriver,
  record: DiagnosticBundleRecord,
): DiagnosticsUploadResponse {
  return {
    uploadEnabled: true,
    shareOnly: false,
    uploadId: record.id,
    status: record.status,
    storageUrl: storageUrlOf(store, record),
    replayed: true,
    ...(warningsOf(record) === undefined ? {} : { warnings: warningsOf(record) }),
  };
}

/** 首次响应（新建 + 直传表单） */
function presentCreated(
  store: StorageDriver,
  record: DiagnosticBundleRecord,
  maxBytes: number,
): DiagnosticsUploadResponse {
  const presigned = store.presignPost?.({
    key: record.storageKey,
    maxBytes,
    expiresInSeconds: DIAGNOSTICS_UPLOAD_TTL_SECONDS,
  });
  if (presigned === undefined) throw storageUnavailable();

  return {
    uploadEnabled: true,
    shareOnly: false,
    uploadId: record.id,
    status: record.status,
    upload: {
      method: "post_policy",
      url: presigned.url,
      fields: presigned.fields,
      maxBytes,
      expiresAt: presigned.expiresAt,
    },
    storageUrl: null,
    expiresAt: presigned.expiresAt,
    replayed: false,
    ...(warningsOf(record) === undefined ? {} : { warnings: warningsOf(record) }),
  };
}

/** 审计（只记元数据） */
async function audit(
  context: DiagnosticsContext,
  record: DiagnosticBundleRecord,
  replayed: boolean,
): Promise<void> {
  await writeOperationAudit({
    action: "diagnostics.bundle-upload",
    resource: "diagnostic_bundle",
    targetId: record.id,
    summary: replayed ? "诊断包回放" : "诊断包建单",
    actorRole: "app-device",
    ip: context.ip,
    requestId: context.requestId,
    metadata: {
      sizeBytes: record.sizeBytes,
      includesLogs: record.includesLogs,
      status: record.status,
      replayed,
    },
  });
}

/** 回放分支：核验对象后再定状态 */
async function replay(
  context: DiagnosticsContext,
  existing: DiagnosticBundleRecord,
  now: Date,
): Promise<DiagnosticsUploadResponse> {
  if (existing.status === "rejected") throw integrityError();
  if (existing.status === "available") {
    await audit(context, existing, true);
    return presentExisting(await driver(), existing);
  }

  const store = await driver();
  const passed = await verifyObject(store, existing);
  if (!passed) {
    await dropObject(store, existing.storageKey);
    await markDiagnosticBundle({ id: existing.id, status: "rejected", now });
    await audit(context, { ...existing, status: "rejected" }, true);
    throw integrityError();
  }

  await markDiagnosticBundle({ id: existing.id, status: "available", now });
  const updated: DiagnosticBundleRecord = { ...existing, status: "available", verifiedAt: now };

  await audit(context, updated, true);
  return presentExisting(store, updated);
}

/** 新建分支 */
async function create(
  context: DiagnosticsContext,
  request: DiagnosticsRequest,
  maxBytes: number,
  now: Date,
): Promise<DiagnosticsUploadResponse> {
  const uploadId = prefixedId("diagnostic", now.getTime());
  const record = await createDiagnosticBundle({
    id: uploadId,
    deviceId: context.device.deviceId,
    accountId: context.device.accountId,
    bundleSha256: request.bundleSha256,
    sizeBytes: request.sizeBytes,
    includesLogs: request.includesLogs,
    bundleVersion: request.bundleVersion,
    sensitiveScanState: request.sensitiveScan.state,
    scannerVersion: request.sensitiveScan.scannerVersion,
    findingCount: request.sensitiveScan.findingCount,
    storageKey: storageKeyOf(context.device.deviceId, uploadId),
    now,
  });

  const response = presentCreated(await driver(), record, maxBytes);
  await audit(context, record, false);
  return response;
}

/** 诊断域处理器 */
export const diagnosticsProcedures = {
  uploadBundle: implement(diagnosticsContract)
    .$context<Context>()
    .use(deviceAuthMiddleware)
    .uploadBundle.handler(async ({ context, input }) => {
      if (!(await diagnosticsUploadEnabled())) throw disabled();

      takeRateLimit(context.device.deviceId, context.resHeaders);

      const maxBytes = resolveDiagnosticsMaxBytes();
      const checked = validateDiagnosticsRequest(input, maxBytes);
      if (!checked.ok) throw violationError(checked.violation);

      const now = new Date();
      const since = new Date(now.getTime() - DIAGNOSTICS_IDEMPOTENCY_TTL_MS);
      const existing = await findDiagnosticBundle({
        deviceId: context.device.deviceId,
        bundleSha256: checked.value.bundleSha256,
        since,
      });
      if (existing !== null) return replay(context, existing, now);

      return create(context, checked.value, maxBytes, now);
    }),
};
