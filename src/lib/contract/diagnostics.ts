/**
 * 诊断包上传契约常量与校验（P3-03：APP API-79）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md` §3（`:186-231`）；`tasks/plan.md` P3-03。
 *
 * 口径：
 * - 通道默认关闭（`feature_flags` 键 `diagnostics.uploadEnabled`），关闭时在读取
 *   请求体前直接 404 `EC-89`（不得回 501）；
 * - 请求体只带元数据，包内容按响应里的 S3 POST policy 直传（不内联 JSON）；
 * - 体积上界默认 20 MiB，可由 `DIAGNOSTICS_BUNDLE_MAX_BYTES` 覆盖（bootstrap 的
 *   `featureFlags` 当前只下发布尔，数值上界走环境变量，见 `docs/requirements/
 *   app-v2-api-integration-plan.md` §7.19）；
 * - 幂等键 `deviceId+bundleSha256`，窗口 7 天：同设备同摘要返回同一 `uploadId`。
 */

import { asRecord } from "@/lib/json";

/** 诊断包体积上界默认值（20 MiB，APP API-79） */
export const DIAGNOSTICS_MAX_BYTES_DEFAULT = 20 * 1024 * 1024;

/** 体积上界环境变量名 */
export const DIAGNOSTICS_MAX_BYTES_ENV = "DIAGNOSTICS_BUNDLE_MAX_BYTES";

/** 上界硬顶（防止误配成无界） */
export const DIAGNOSTICS_MAX_BYTES_CEILING = 64 * 1024 * 1024;

/** 直传 URL 有效期（15 分钟，APP API-79） */
export const DIAGNOSTICS_UPLOAD_TTL_SECONDS = 900;

/** 只读下载 URL 有效期（24 小时，APP API-79） */
export const DIAGNOSTICS_STORAGE_TTL_SECONDS = 86_400;

/** 幂等窗口（7 天，APP API-79） */
export const DIAGNOSTICS_IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 频控：次数（1 次/分钟/设备） */
export const DIAGNOSTICS_RATE_LIMIT_MAX = 1;

/** 频控：窗口（毫秒） */
export const DIAGNOSTICS_RATE_WINDOW_MS = 60_000;

/** 端侧敏感内容扫描状态（`sensitiveScan.state`） */
export const SENSITIVE_SCAN_STATES = ["passed", "skipped", "unavailable"] as const;

/** 端侧敏感内容扫描状态类型 */
export type SensitiveScanState = (typeof SENSITIVE_SCAN_STATES)[number];

/** `bundleSha256` 形态（64 位小写十六进制） */
export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/** `bundleVersion` 最大长度 */
export const BUNDLE_VERSION_MAX_LENGTH = 64;

/** `scannerVersion` 最大长度 */
export const SCANNER_VERSION_MAX_LENGTH = 64;

/** 诊断包状态（`awaiting_upload` → `available` / `rejected`） */
export const DIAGNOSTIC_BUNDLE_STATUSES = [
  "awaiting_upload",
  "verifying",
  "available",
  "rejected",
  "expired",
] as const;

/** 诊断包状态类型 */
export type DiagnosticBundleStatus = (typeof DIAGNOSTIC_BUNDLE_STATUSES)[number];

/** 校验失败的错误码（目录冻结值） */
export type DiagnosticsViolationCode = "EC-54" | "EC-55" | "EC-76";

/** 校验失败 */
export interface DiagnosticsViolation {
  /** 目录错误码：缺字段 400 / 格式非法 422 / 体积越界 413 */
  code: DiagnosticsViolationCode;
  /** 出错字段 */
  field: string;
  /** 机器可读原因 */
  reason: string;
  /** 附加数据（如 `maxBytes`） */
  data?: Record<string, unknown>;
}

/** 校验结果 */
export type DiagnosticsCheck<T> =
  | { ok: true; value: T }
  | { ok: false; violation: DiagnosticsViolation };

/** 端侧自检结果 */
export interface SensitiveScan {
  /** 扫描状态 */
  state: SensitiveScanState;
  /** 扫描器版本 */
  scannerVersion: string;
  /** 命中数量 */
  findingCount: number;
}

/** 归一化后的上传请求 */
export interface DiagnosticsRequest {
  /** 本地包摘要（64 位小写十六进制） */
  bundleSha256: string;
  /** 精确字节数 */
  sizeBytes: number;
  /** 是否含本地日志 */
  includesLogs: boolean;
  /** 包格式版本（可缺省） */
  bundleVersion: string | null;
  /** 端侧自检结果 */
  sensitiveScan: SensitiveScan;
}

/**
 * 解析体积上界（环境变量覆盖，缺省 20 MiB，夹到 1 字节~64 MiB）。
 *
 * @param env - 环境变量视图（默认 `process.env`）
 * @returns 生效的字节上界
 */
export function resolveDiagnosticsMaxBytes(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env[DIAGNOSTICS_MAX_BYTES_ENV];
  const parsed = raw === undefined ? Number.NaN : Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DIAGNOSTICS_MAX_BYTES_DEFAULT;
  return Math.min(parsed, DIAGNOSTICS_MAX_BYTES_CEILING);
}

/** 构造缺字段失败 */
function missing(field: string): DiagnosticsCheck<never> {
  return { ok: false, violation: { code: "EC-54", field, reason: "required" } };
}

/** 构造格式非法失败 */
function invalid(
  field: string,
  reason: string,
  data?: Record<string, unknown>,
): DiagnosticsCheck<never> {
  return { ok: false, violation: { code: "EC-55", field, reason, ...(data ? { data } : {}) } };
}

/** 取对象视图（非对象 → null） */
function objectView(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  return asRecord(raw);
}

/** 校验摘要 */
function parseSha256(raw: unknown): DiagnosticsCheck<string> {
  if (raw === undefined || raw === null) return missing("bundleSha256");
  if (typeof raw !== "string") return invalid("bundleSha256", "not_string");
  if (!SHA256_HEX_PATTERN.test(raw)) return invalid("bundleSha256", "format");
  return { ok: true, value: raw };
}

/** 校验字节数（越界 413 `EC-76`） */
function parseSize(raw: unknown, maxBytes: number): DiagnosticsCheck<number> {
  if (raw === undefined || raw === null) return missing("sizeBytes");
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    return invalid("sizeBytes", "not_positive_integer");
  }
  if (raw > maxBytes) {
    return {
      ok: false,
      violation: {
        code: "EC-76",
        field: "sizeBytes",
        reason: "bundle_too_large",
        data: { maxBytes },
      },
    };
  }
  return { ok: true, value: raw };
}

/** 校验布尔 */
function parseBoolean(raw: unknown, field: string): DiagnosticsCheck<boolean> {
  if (raw === undefined || raw === null) return missing(field);
  if (typeof raw !== "boolean") return invalid(field, "not_boolean");
  return { ok: true, value: raw };
}

/** 校验可缺省字符串 */
function parseOptionalText(
  raw: unknown,
  field: string,
  maxLength: number,
): DiagnosticsCheck<string | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") return invalid(field, "not_string");
  if (raw.length === 0 || raw.length > maxLength) return invalid(field, "length");
  return { ok: true, value: raw };
}

/** 校验扫描状态 */
function parseScanState(raw: unknown): DiagnosticsCheck<SensitiveScanState> {
  if (typeof raw !== "string") return invalid("sensitiveScan.state", "not_string");
  const state = SENSITIVE_SCAN_STATES.find((candidate) => candidate === raw);
  if (state === undefined) return invalid("sensitiveScan.state", "unknown_state");
  return { ok: true, value: state };
}

/**
 * 校验自检命中数（`passed` 必须为 0）。
 *
 * @param raw - 原始 `findingCount`
 * @param state - 已校验的扫描状态
 * @returns 命中数或首个失败项
 */
function parseFindingCount(raw: unknown, state: SensitiveScanState): DiagnosticsCheck<number> {
  if (raw === undefined || raw === null) return missing("sensitiveScan.findingCount");
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 0) {
    return invalid("sensitiveScan.findingCount", "not_non_negative_integer");
  }
  if (state === "passed" && raw !== 0) {
    return invalid("sensitiveScan.findingCount", "sensitive_finding");
  }
  return { ok: true, value: raw };
}

/** 校验自检结果 */
function parseSensitiveScan(raw: unknown): DiagnosticsCheck<SensitiveScan> {
  if (raw === undefined || raw === null) return missing("sensitiveScan");
  const view = objectView(raw);
  if (view === null) return invalid("sensitiveScan", "not_object");

  const state = parseScanState(view.state);
  if (!state.ok) return state;

  const scannerVersion = parseOptionalText(
    view.scannerVersion,
    "sensitiveScan.scannerVersion",
    SCANNER_VERSION_MAX_LENGTH,
  );
  if (!scannerVersion.ok) return scannerVersion;
  if (scannerVersion.value === null) return missing("sensitiveScan.scannerVersion");

  const findingCount = parseFindingCount(view.findingCount, state.value);
  if (!findingCount.ok) return findingCount;

  return {
    ok: true,
    value: {
      state: state.value,
      scannerVersion: scannerVersion.value,
      findingCount: findingCount.value,
    },
  };
}

/**
 * 校验并归一化 API-79 请求体。
 *
 * @param raw - 原始请求体（未信任）
 * @param maxBytes - 生效的字节上界
 * @returns 归一化请求或首个失败项（字段顺序固定，首错即返回）
 */
export function validateDiagnosticsRequest(
  raw: unknown,
  maxBytes: number,
): DiagnosticsCheck<DiagnosticsRequest> {
  const view = objectView(raw);
  if (view === null) return invalid("body", "not_object");

  const sha = parseSha256(view.bundleSha256);
  if (!sha.ok) return sha;

  const size = parseSize(view.sizeBytes, maxBytes);
  if (!size.ok) return size;

  const includesLogs = parseBoolean(view.includesLogs, "includesLogs");
  if (!includesLogs.ok) return includesLogs;

  const bundleVersion = parseOptionalText(
    view.bundleVersion,
    "bundleVersion",
    BUNDLE_VERSION_MAX_LENGTH,
  );
  if (!bundleVersion.ok) return bundleVersion;

  const scan = parseSensitiveScan(view.sensitiveScan);
  if (!scan.ok) return scan;

  return {
    ok: true,
    value: {
      bundleSha256: sha.value,
      sizeBytes: size.value,
      includesLogs: includesLogs.value,
      bundleVersion: bundleVersion.value,
      sensitiveScan: scan.value,
    },
  };
}
