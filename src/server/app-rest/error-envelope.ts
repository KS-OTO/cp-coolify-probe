/**
 * App REST 错误信封归一化（D1 收口，2026-11-22）。
 *
 * 契约真源 `docs/contracts/schema/envelope.schema.json`：任何 ≥400 响应体
 * 必须是 7 字段信封（`code/messageKey/message/data/traceId/requestId/serverTime`），
 * `code` 恒为目录 `EC-nn`。但 oRPC 的三类错误出口形态不一致：
 *
 * 1. **业务码**（`ORPCError("EC-98", …)`）→ `{defined:true, code, message, data?}`，
 *    缺 `messageKey/traceId/requestId/serverTime`，多 `defined`；
 * 2. **内置码**（`BAD_REQUEST`/`UNAUTHORIZED`/`RATE_LIMITED`/`TIMEOUT`/
 *    `PAYLOAD_TOO_LARGE`/`INTERNAL_SERVER_ERROR` 等）→ 同上形态 + 历史符号码；
 * 3. **插件层**（body 超限 413 等）→ 空体或纯文本。
 *
 * 本模块在 handler 出口统一改写为契约信封：
 * - 业务目录码：逐字保留 `code`（目录即真源，messageKey/状态取目录条目）；
 * - 内置码：按 {@link NATIVE_ERROR_CODE_MAP} 映射为目录码（目录已登记映射依据，
 *   `devices/contracts.ts:25` 的「补齐后替换」批注即此先例）；
 * - 插件层空体：按 {@link STATUS_FALLBACK_CODE} 从状态合成；
 * - 兜底：任何无法判定的错误 → `EC-901`（503）或 `EC-906`（500），绝不透出
 *   未登记码（契约 C-02）。
 *
 * @remarks
 * - 成功响应（<400）与非 JSON 体一律原样返回；改写**只**针对 ≥400。
 * - 原响应的 HTTP 状态优先保留：仅当目录条目不含该状态时才用条目默认状态
 *   （`#64` 裁定「一码一状态」，映射必须保证码与状态一致）。
 * - `data` 仅保留白名单键（`code/reason/field/fields/hint/retryAfter`），防止
 *   `issues` 等内部结构泄漏（`validation-error.ts` 已剥离，这里再兜一层）。
 * - 数据面（`src/server/data-plane/server.ts`）与 Next 挂载点共用本实现。
 */

import {
  envelopeResponse,
  failEnvelope,
  type Envelope,
  type EnvelopeContext,
  type ErrorData,
} from "@/lib/contract/envelope";
import { lookupReturnableError } from "@/lib/contract/errors";
import { asRecord } from "@/lib/json";

/** oRPC 内置/历史符号码 → 目录 `EC-nn`（`errors.yaml` 为映射真源） */
export const NATIVE_ERROR_CODE_MAP: Readonly<Record<string, string>> = {
  BAD_REQUEST: "EC-54",
  VALIDATION_ERROR: "EC-54",
  UNAUTHORIZED: "EC-04",
  FORBIDDEN: "EC-29",
  NOT_FOUND: "EC-30",
  RATE_LIMITED: "EC-05",
  TIMEOUT: "EC-15",
  GATEWAY_TIMEOUT: "EC-15",
  PAYLOAD_TOO_LARGE: "EC-905",
  INTERNAL_SERVER_ERROR: "EC-906",
};

/**
 * App 面历史符号码 → 目录码（`docs/audit/api-docs-review-2026-11-22.md` D-2）。
 *
 * 这些字面量来自 v1.2 路由层（`RULE_DATA_ERROR_STATUS_MAP`），语义与内置码
 * 不同（`VALIDATION_ERROR` 在规则域是 422 而非 400），因此单独成表并按
 * **原状态**判定分支；命中后强制保留原 HTTP 状态（见 {@link resolveCode}）。
 */
export const LEGACY_ERROR_CODE_MAP: Readonly<Record<string, string>> = {
  NOT_FOUND: "EC-30",
  QUOTA_EXCEEDED: "EC-22",
  FORBIDDEN_BANNED: "EC-907",
  STORAGE_UNAVAILABLE: "EC-908",
};

/** 非 JSON/空体时按状态合成目录码；未列出 → `EC-901` */
export const STATUS_FALLBACK_CODE: Readonly<Record<number, string>> = {
  400: "EC-54",
  401: "EC-04",
  403: "EC-29",
  404: "EC-30",
  422: "EC-55",
  429: "EC-05",
  413: "EC-905",
  500: "EC-906",
  503: "EC-901",
  504: "EC-15",
};

/**
 * `data` 白名单键：`ErrorData` 全集 + 目录允许的补充键 `code`。
 *
 * `code` 是文档承诺的**域内细分码**（如诊断上传频控的 `DIAGNOSTICS_UPLOAD_RATE_LIMITED`，
 * `app-v2-api-integration-plan.md` API-75），`envelope.schema.json#/$defs/errorData`
 * 允许扩展键；不放进白名单就会被静默吞掉（P1-4）。
 */
const DATA_ALLOWED_KEYS = new Set(["code", "reason", "field", "fields", "hint", "retryAfter"]);

/** 归一化所需的请求级上下文 */
export interface ErrorEnvelopeContext extends EnvelopeContext {
  /** 请求 ID（裸 UUIDv7，`failEnvelope` 会补 `req_` 前缀写入 body） */
  requestId: string;
  /** 链路 ID */
  traceId: string;
  /** 可注入服务端时间（测试用） */
  serverTime?: string;
}

/**
 * 白名单后的错误 `data`：`ErrorData` + 目录允许的细分码。
 *
 * @remarks 只在运行时使用；`failEnvelope` 按 `ErrorData` 结构接收（多余键不参与校验）。
 */
type EnvelopeErrorData = ErrorData & { code?: string };

/**
 * 从 oRPC 错误体中提取可安全回传的 `data`。
 *
 * @param raw - 错误体 `data`（任意形态）
 * @returns 合法 `data`；不含任何白名单键时为 `null`
 */
function toErrorData(raw: unknown): EnvelopeErrorData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = asRecord(raw);
  const out: Record<string, unknown> = {};
  for (const key of DATA_ALLOWED_KEYS) {
    if (key in source) out[key] = source[key];
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** 解析结果：目录码 + 是否强制保留原 HTTP 状态（历史符号码过渡期语义） */
interface ResolvedCode {
  code: string;
  keepStatus: boolean;
}

/** ≥400 响应体的完整解析产物（含白名单 `data`） */
interface ParsedErrorBody extends ResolvedCode {
  data: EnvelopeErrorData | null;
}
/**
 * 解析错误体的 `code`。
 *
 * - `EC-nn`：逐字使用目录码；
 * - 历史符号码：先过 {@link LEGACY_ERROR_CODE_MAP}（保原状态）；
 * - 内置码：过 {@link NATIVE_ERROR_CODE_MAP}；`VALIDATION_ERROR` 按状态分流 ——
 *   422（规则域字段校验）→ `EC-55` 并保 422，其余（通用入参）→ `EC-54`。
 *
 * @param raw - 错误体 `code`
 * @param status - 原响应 HTTP 状态
 * @returns 目录码与状态策略；无码时 `null`
 */
function resolveCode(raw: unknown, status: number): ResolvedCode | null {
  if (typeof raw !== "string" || raw === "") return null;
  if (raw === "VALIDATION_ERROR") {
    return status === 422
      ? { code: "EC-55", keepStatus: true }
      : { code: "EC-54", keepStatus: false };
  }
  const legacy = LEGACY_ERROR_CODE_MAP[raw];
  if (legacy) return { code: legacy, keepStatus: true };
  return { code: NATIVE_ERROR_CODE_MAP[raw] ?? raw, keepStatus: false };
}

/**
 * 依目录条目与原状态确定最终 HTTP 状态。
 *
 * @param entry - 目录条目
 * @param original - 原响应状态
 * @returns 原状态在条目允许列表内则保留，否则取条目首个状态
 */
function resolveStatus(entryHttp: readonly number[], original: number): number {
  return entryHttp.includes(original) ? original : (entryHttp[0] ?? 503);
}

/**
 * `Content-Length` 超过硬上限时直接回 `413 EC-905`。
 *
 * 插件层（`RequestLimitHandlerPlugin`）依赖读取流后在响应阶段拒绝，
 * 在部分运行时（Next dev / 边缘代理）会表现为空体 413 甚至 503；
 * 声明了长度时提前拒绝，保证端侧始终拿到确定的 413 契约信封。
 *
 * @param request - 请求
 * @param context - 请求级上下文
 * @param limit - 允许的最大字节数
 * @returns 超限响应；未超限或长度未知时 `null`
 */
export function oversizedBodyResponse(
  request: Request,
  context: ErrorEnvelopeContext,
  limit: number,
): Response | null {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(declared) || declared <= limit) return null;
  const entry = lookupReturnableError("EC-905") ?? lookupReturnableError("EC-901");
  if (!entry) {
    throw new Error("error catalog missing EC-905");
  }
  const envelope = failEnvelope(entry, context, { reason: "body_too_large" });
  return envelopeResponse(envelope, 413, { "x-request-id": context.requestId });
}

/**
 * 429 补齐 `data.retryAfter`，保证与响应头 `Retry-After` 一致（P1-4）。
 *
 * 取值优先级：原响应头 `Retry-After`（频控插件写入）→ 体里已有的合法
 * `retryAfter` → 回落 1 秒。端侧必须能拿到确定退避值，不能空等。
 *
 * @param data - 已过白名单的 `data`
 * @param header - 原响应 `Retry-After` 头
 * @returns 必含 `retryAfter` 的 `data`
 */
function withRetryAfter(data: EnvelopeErrorData | null, header: string | null): EnvelopeErrorData {
  const fromHeader = header === null ? Number.NaN : Number.parseInt(header, 10);
  const existing = data?.retryAfter;
  const retryAfter =
    Number.isFinite(fromHeader) && fromHeader >= 0
      ? fromHeader
      : typeof existing === "number" && Number.isFinite(existing) && existing >= 0
        ? existing
        : 1;
  return { ...data, retryAfter };
}

/**
 * 把任意 ≥400 响应改写为契约错误信封。
 *
 * @param response - oRPC（含插件）产出响应
 * @param context - 请求级上下文
 * @returns 契约信封响应（保留原 `Retry-After` 等头，重写 `content-type`）
 */
export async function normalizeErrorEnvelope(
  response: Response,
  context: ErrorEnvelopeContext,
): Promise<Response> {
  const original = response.status;
  if (original < 400) return response;

  const parsed = await readErrorBody(response, original);
  const entry = lookupReturnableError(parsed.code) ?? lookupReturnableError("EC-901");
  if (!entry) {
    // 目录缺失属于构建期门禁职责，运行期理论不可达；防御式兜底
    throw new Error("error catalog missing fallback entry");
  }
  const status = parsed.keepStatus ? original : resolveStatus(entry.httpStatus, original);
  // 429 恒带 `Retry-After` 与 `data.retryAfter`（`envelopeResponse` 依后者回写头）
  const data =
    status === 429 ? withRetryAfter(parsed.data, response.headers.get("retry-after")) : parsed.data;
  // message 恒 null：语义走 messageKey（端侧三语自译），不泄漏内部中文文案
  const envelope: Envelope<never> = failEnvelope(entry, context, data ?? undefined);
  return envelopeResponse(envelope, status, { "x-request-id": context.requestId });
}

/**
 * 解析 ≥400 响应体并决定目录码、状态策略与 `data`。
 *
 * @param response - oRPC（含插件）产出响应
 * @param status - 原响应 HTTP 状态
 * @returns 目录码 + 是否保原状态 + 白名单 `data`（空体走状态兜底）
 */
async function readErrorBody(response: Response, status: number): Promise<ParsedErrorBody> {
  let code: string | null = null;
  let keepStatus = false;
  let data: ErrorData | null = null;
  try {
    const body = asRecord(await response.json());
    const resolved = resolveCode(body.code, status);
    if (resolved) {
      code = resolved.code;
      keepStatus = resolved.keepStatus;
    }
    data = toErrorData(body.data);
  } catch {
    // 空体 / 非 JSON：走状态兜底（413 等）
  }
  if (code === null) {
    code = STATUS_FALLBACK_CODE[status] ?? "EC-901";
    // 插件层空体（413）无法自述原因，补稳定 reason 供端侧分支
    if (status === 413) data = { reason: "body_too_large" };
  }
  return { code, keepStatus, data };
}
