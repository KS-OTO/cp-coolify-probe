/**
 * App 反馈契约常量与校验（P3-04：APP API-48 提交反馈）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md:645-698`；`tasks/plan.md` P3-04。
 *
 * 口径：
 * - 正文服务端契约上限 **1000** 字（页面层 500 字只是 UI 限制）；
 * - `clientFeedbackId` 由端侧生成，缺失 400 `EC-54`、格式错 422 `EC-55`；
 * - `includeDiagnostics` 必填（不得由服务端补默认），通道关闭时必须为 false；
 * - 频控双向：3 次/分钟/设备（`EC-05`）与 10 次/天/设备（`EC-62`）。
 *
 * @remarks
 * 「生成诊断包需单独同意」（APP `06:664`）由端侧在打包前完成，CP 无该同意的
 * 服务端状态可核（诊断域只有通道开关），故 `EC-47` 不由本端点在服务端判定；
 * 差异入册 `docs/requirements/app-v2-api-integration-plan.md` §7.20。
 */
import { isUuidV7 } from "@/lib/contract/idempotency";
import { asRecord } from "@/lib/json";

/** 反馈分类（APP `06:657`） */
export const FEEDBACK_CATEGORIES = ["bug", "suggestion", "content", "other"] as const;

/** 反馈分类类型 */
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

/** 正文最大字符数（服务端契约上限） */
export const FEEDBACK_CONTENT_MAX = 1000;

/** 联系方式最大长度 */
export const CONTACT_EMAIL_MAX = 254;

/** 站内路由最大长度 */
export const FEEDBACK_PAGE_MAX = 128;

/** traceId 最大长度 */
export const FEEDBACK_TRACE_MAX = 64;

/** 客户端版本最大长度 */
export const FEEDBACK_VERSION_MAX = 64;

/** 平台与版本最大长度 */
export const FEEDBACK_OS_MAX = 64;

/** 语言标记最大长度 */
export const FEEDBACK_LOCALE_MAX = 35;

/** 频控：3 次/分钟/设备 */
export const FEEDBACK_RATE_LIMIT_MAX = 3;

/** 频控窗口（毫秒） */
export const FEEDBACK_RATE_WINDOW_MS = 60_000;

/** 日限额：10 次/天/设备 */
export const FEEDBACK_DAILY_MAX = 10;

/** 幂等窗口（24 小时，APP `06:697`） */
export const FEEDBACK_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

/** 邮箱形态（仅做结构判定，不做 MX 校验） */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

/** 语义版本 + 构建号（`2.0.0+120` / `2.0.0-beta.1+120`） */
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)*$/;

/** BCP-47 语言标记（`zh-CN` / `en` / `zh-Hant-TW`） */
const LOCALE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

/** 违约码（只可能是「缺字段」或「字段值非法」） */
export type FeedbackViolationCode = "EC-54" | "EC-55";

/** 违约描述 */
export interface FeedbackViolation {
  /** 错误码 */
  code: FeedbackViolationCode;
  /** 字段名 */
  field: string;
  /** 原因（端侧定位用） */
  reason?: string;
}

/** 校验结果 */
export type FeedbackCheck<T> = { ok: true; value: T } | { ok: false; violation: FeedbackViolation };

/** 归一化后的反馈请求 */
export interface FeedbackRequest {
  /** 端侧幂等键（UUIDv7，小写） */
  clientFeedbackId: string;
  /** 分类 */
  category: FeedbackCategory;
  /** 正文（已去首尾空白） */
  content: string;
  /** 联系方式 */
  contactEmail: string | null;
  /** 站内路由 */
  page: string | null;
  /** 是否附带诊断包 */
  includeDiagnostics: boolean;
  /** 关联诊断包（`includeDiagnostics=false` 恒空） */
  diagnosticBundleId: string | null;
  /** 端侧 traceId */
  traceId: string | null;
  /** 客户端版本 */
  appVersion: string;
  /** 平台与版本 */
  os: string;
  /** 语言标记 */
  locale: string;
}

/** 校验选项 */
export interface FeedbackValidationOptions {
  /** 诊断上传通道是否开启（`diagnostics.uploadEnabled`） */
  diagnosticsEnabled: boolean;
}

/**
 * 是否为合法分类。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isFeedbackCategory(value: string): value is FeedbackCategory {
  return (FEEDBACK_CATEGORIES as readonly string[]).includes(value);
}

/**
 * 是否为结构合法的邮箱。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isValidContactEmail(value: string): boolean {
  return value.length <= CONTACT_EMAIL_MAX && EMAIL_PATTERN.test(value);
}

/**
 * 是否为可接受的站内路由（相对路径，禁协议与协议相对路径）。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isSafeRelativeRoute(value: string): boolean {
  if (value.length === 0 || value.length > FEEDBACK_PAGE_MAX) return false;
  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("\\") || value.includes("\u0000")) return false;
  const queryStart = value.indexOf("?");
  const pathPart = queryStart === -1 ? value : value.slice(0, queryStart);
  return !pathPart.includes("://") && !pathPart.includes(":");
}

/**
 * 是否为「语义版本 + 构建号」形态。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isSemverWithBuild(value: string): boolean {
  return value.length <= FEEDBACK_VERSION_MAX && VERSION_PATTERN.test(value);
}

/**
 * 是否为 BCP-47 语言标记。
 *
 * @param value - 待判定值
 * @returns 合法返回 true
 */
export function isLocaleTag(value: string): boolean {
  return value.length <= FEEDBACK_LOCALE_MAX && LOCALE_PATTERN.test(value);
}

/**
 * 读取字符串字段（缺失与类型错分开）。
 *
 * @param raw - 原始请求对象
 * @param field - 字段名
 * @param required - 是否必填
 * @returns 字符串值；未提供的可空字段返回 `null`
 */
function readString(
  raw: Record<string, unknown>,
  field: string,
  required: boolean,
): { value: string | null } | { violation: FeedbackViolation } {
  const value = raw[field];
  if (value === undefined || value === null) {
    return required ? { violation: { code: "EC-54", field } } : { value: null };
  }
  if (typeof value !== "string")
    return { violation: { code: "EC-55", field, reason: "not_a_string" } };
  if (required && value.trim() === "") return { violation: { code: "EC-54", field } };
  return { value };
}

/**
 * 值非法（`EC-55`）。
 *
 * @param field - 字段名
 * @param reason - 原因
 * @returns 失败结果
 */
function invalid(field: string, reason: string): FeedbackCheck<never> {
  return { ok: false, violation: { code: "EC-55", field, reason } };
}

/** 身份与正文三字段 */
interface IdentityFields {
  clientFeedbackId: string;
  category: FeedbackCategory;
  content: string;
}

/**
 * 校验 `clientFeedbackId` / `category` / `content`。
 *
 * @param body - 请求体
 * @returns 归一化三字段
 */
function readIdentity(body: Record<string, unknown>): FeedbackCheck<IdentityFields> {
  const clientId = readString(body, "clientFeedbackId", true);
  if ("violation" in clientId) return { ok: false, violation: clientId.violation };
  if (clientId.value === null || !isUuidV7(clientId.value))
    return invalid("clientFeedbackId", "not_uuidv7");

  const category = readString(body, "category", true);
  if ("violation" in category) return { ok: false, violation: category.violation };
  if (category.value === null || !isFeedbackCategory(category.value))
    return invalid("category", "unknown");

  const content = readContent(body);
  if (!content.ok) return content;

  return {
    ok: true,
    value: {
      clientFeedbackId: clientId.value.toLowerCase(),
      category: category.value,
      content: content.value,
    },
  };
}

/**
 * 校验正文（去空白后 1~1000 字）。
 *
 * @param body - 请求体
 * @returns 归一化正文
 */
function readContent(body: Record<string, unknown>): FeedbackCheck<string> {
  const content = readString(body, "content", true);
  if ("violation" in content) return { ok: false, violation: content.violation };
  const trimmed = (content.value ?? "").trim();
  if (trimmed.length === 0 || trimmed.length > FEEDBACK_CONTENT_MAX)
    return invalid("content", "length");
  return { ok: true, value: trimmed };
}

/** 联系方式两字段 */
interface ContactFields {
  contactEmail: string | null;
  page: string | null;
}

/**
 * 校验 `contactEmail` / `page`。
 *
 * @param body - 请求体
 * @returns 归一化两字段
 */
function readContact(body: Record<string, unknown>): FeedbackCheck<ContactFields> {
  const contactEmail = readString(body, "contactEmail", false);
  if ("violation" in contactEmail) return { ok: false, violation: contactEmail.violation };
  if (contactEmail.value !== null && !isValidContactEmail(contactEmail.value)) {
    return invalid("contactEmail", "invalid");
  }

  const page = readString(body, "page", false);
  if ("violation" in page) return { ok: false, violation: page.violation };
  if (page.value !== null && !isSafeRelativeRoute(page.value))
    return invalid("page", "not_relative_route");

  return { ok: true, value: { contactEmail: contactEmail.value, page: page.value } };
}

/** 诊断两字段 */
interface DiagnosticsFields {
  includeDiagnostics: boolean;
  diagnosticBundleId: string | null;
}

/**
 * 校验 `includeDiagnostics` / `diagnosticBundleId`（含通道开关门禁）。
 *
 * @param body - 请求体
 * @param options - 通道状态
 * @returns 归一化两字段
 */
function readDiagnosticsFields(
  body: Record<string, unknown>,
  options: FeedbackValidationOptions,
): FeedbackCheck<DiagnosticsFields> {
  const includeDiagnostics = body.includeDiagnostics;
  if (typeof includeDiagnostics !== "boolean") {
    return { ok: false, violation: { code: "EC-54", field: "includeDiagnostics" } };
  }

  const bundle = readString(body, "diagnosticBundleId", false);
  if ("violation" in bundle) return { ok: false, violation: bundle.violation };

  if (!includeDiagnostics) {
    // 未附带诊断时该字段只作本地引用，不落库
    return { ok: true, value: { includeDiagnostics: false, diagnosticBundleId: null } };
  }
  if (!options.diagnosticsEnabled) {
    return {
      ok: false,
      violation: { code: "EC-54", field: "includeDiagnostics", reason: "diagnostics_disabled" },
    };
  }
  if (bundle.value === null || bundle.value.trim() === "") {
    return {
      ok: false,
      violation: { code: "EC-54", field: "diagnosticBundleId", reason: "required" },
    };
  }
  return { ok: true, value: { includeDiagnostics: true, diagnosticBundleId: bundle.value } };
}

/** 运行环境四字段 */
interface RuntimeFields {
  traceId: string | null;
  appVersion: string;
  os: string;
  locale: string;
}

/**
 * 校验 `traceId` / `appVersion` / `os` / `locale`。
 *
 * @param body - 请求体
 * @returns 归一化四字段
 */
function readRuntime(body: Record<string, unknown>): FeedbackCheck<RuntimeFields> {
  const trace = readTrace(body);
  if (!trace.ok) return trace;
  const platform = readPlatform(body);
  if (!platform.ok) return platform;
  return { ok: true, value: { traceId: trace.value, ...platform.value } };
}

/**
 * 校验 `traceId`（可选，≤64）。
 *
 * @param body - 请求体
 * @returns 归一化值
 */
function readTrace(body: Record<string, unknown>): FeedbackCheck<string | null> {
  const trace = readString(body, "traceId", false);
  if ("violation" in trace) return { ok: false, violation: trace.violation };
  if (trace.value !== null && trace.value.length > FEEDBACK_TRACE_MAX)
    return invalid("traceId", "too_long");
  return { ok: true, value: trace.value };
}

/**
 * 校验 `appVersion` / `os` / `locale`。
 *
 * @param body - 请求体
 * @returns 归一化三字段
 */
function readPlatform(
  body: Record<string, unknown>,
): FeedbackCheck<Pick<RuntimeFields, "appVersion" | "os" | "locale">> {
  const appVersion = readAppVersion(body);
  if (!appVersion.ok) return appVersion;
  const platform = readOsLocale(body);
  if (!platform.ok) return platform;
  return { ok: true, value: { appVersion: appVersion.value, ...platform.value } };
}

/**
 * 校验 `appVersion`（`x.y.z` 可选 `+build`）。
 *
 * @param body - 请求体
 * @returns 归一化版本号
 */
function readAppVersion(body: Record<string, unknown>): FeedbackCheck<string> {
  const appVersion = readString(body, "appVersion", true);
  if ("violation" in appVersion) return { ok: false, violation: appVersion.violation };
  if (appVersion.value === null || !isSemverWithBuild(appVersion.value)) {
    return invalid("appVersion", "not_semver");
  }
  return { ok: true, value: appVersion.value };
}

/**
 * 校验 `os` / `locale`。
 *
 * @param body - 请求体
 * @returns 归一化两字段
 */
function readOsLocale(
  body: Record<string, unknown>,
): FeedbackCheck<Pick<RuntimeFields, "os" | "locale">> {
  const os = readString(body, "os", true);
  if ("violation" in os) return { ok: false, violation: os.violation };
  if (os.value === null || os.value.trim().length === 0 || os.value.length > FEEDBACK_OS_MAX) {
    return invalid("os", "length");
  }

  const locale = readString(body, "locale", true);
  if ("violation" in locale) return { ok: false, violation: locale.violation };
  if (locale.value === null || !isLocaleTag(locale.value)) return invalid("locale", "invalid");

  return { ok: true, value: { os: os.value, locale: locale.value } };
}

/**
 * 校验并归一化反馈请求（顺序固定：身份 → 联系方式 → 诊断 → 运行环境）。
 *
 * @param raw - 原始请求体
 * @param options - 校验选项（诊断通道状态）
 * @returns 归一化结果或首个违约
 */
function readFeedbackFields(
  body: Record<string, unknown>,
  options: FeedbackValidationOptions,
): FeedbackCheck<FeedbackRequest> {
  const identity = readIdentity(body);
  if (!identity.ok) return identity;
  const contact = readContact(body);
  if (!contact.ok) return contact;
  const diagnostics = readDiagnosticsFields(body, options);
  if (!diagnostics.ok) return diagnostics;
  const runtime = readRuntime(body);
  if (!runtime.ok) return runtime;
  return {
    ok: true,
    value: { ...identity.value, ...contact.value, ...diagnostics.value, ...runtime.value },
  };
}

export function validateFeedbackRequest(
  raw: unknown,
  options: FeedbackValidationOptions,
): FeedbackCheck<FeedbackRequest> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return invalid("body", "not_an_object");
  }
  return readFeedbackFields(asRecord(raw), options);
}
