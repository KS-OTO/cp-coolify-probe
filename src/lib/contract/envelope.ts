import { jsonObject } from "@/lib/json";
/**
 * 统一响应信封（唯一真源：`docs/contracts/schema/envelope.schema.json`）。
 *
 * 成功与错误共用同一结构，只有 `code` 取值与 `data` 语义不同：
 * - 成功：`code="OK"`、`messageKey="ok"`、`message=null`、`data` 为对象
 * - 失败：`code="EC-nn"`、`data` 只允许 `null` 或 {@link ErrorData}
 *
 * @remarks
 * - 顶层**只有** 7 个字段：`code/messageKey/message/data/traceId/requestId/serverTime`；
 *   可选 `meta` 是 profile 保留位（当前未启用，不得承载任何语义）。
 * - 未登记的错误码一律降级为 `EC-901`（503），并在日志侧告警——禁止把未知码
 *   直接透出，否则端侧分支依据会漂移（契约 C-02）。
 * - 本模块零外部依赖，可直接 `bun test` 运行。
 */
import { envelopeRequestId, requestIdFromEnvelope } from "@/lib/request-context";
/** 成功码（恒为 `OK`） */
export const OK_CODE = "OK";

/** 成功文案键（恒为 `ok`） */
export const OK_MESSAGE_KEY = "ok";

/** 未登记码的兜底错误码（组织级 900~999 段） */
export const UNKNOWN_CODE_FALLBACK = "EC-901";

/** 错误 `data` 中的单字段错误 */
export interface FieldError {
  /** 出错字段路径（蛇形或驼峰均可，段间 `.`，下标 `[n]`） */
  field: string;
  /** 分支细分（小写蛇形为主，历史大写值保留原样） */
  reason: string;
  /** 该字段的文案键（可选） */
  messageKey?: string;
}

/**
 * 错误信封中 `data` 的唯一合法形态。
 *
 * @remarks 未判定到具体分支时整块省略（保持 `data: null`），不得补默认值。
 */
export interface ErrorData {
  /** 分支细分 */
  reason?: string;
  /** 单字段定位（与 `fields` 互斥） */
  field?: string;
  /** 多字段定位（1~200 条） */
  fields?: FieldError[];
  /** 客户端分流提示（固定小驼峰枚举，如 `device_required` / `deviceState`；02 册 E-04） */
  hint?: string;
  /** 建议重试秒数，必须与响应头 `Retry-After` 一致 */
  retryAfter?: number;
}

/** 信封结构（`T` 为成功载荷类型） */
export interface Envelope<T = unknown> {
  code: string;
  messageKey: string;
  message: null;
  data: T | ErrorData | null;
  traceId: string;
  requestId: string;
  serverTime: string;
  meta?: Record<string, unknown>;
}

/** 构造信封所需的请求级上下文 */
export interface EnvelopeContext {
  /** 裸 UUIDv7（与响应头同值；信封 body 写 `req_` 前缀形态） */
  requestId: string;
  /** 追踪 ID（32 hex），贯穿日志 */
  traceId: string;
  /** 服务端时间（缺省取当前时刻，便于测试注入） */
  serverTime?: string;
}

/** 错误目录条目（由 `scripts/contract/generate-error-catalog.ts` 生成） */
export interface ErrorCatalogEntry {
  /** 机器码 `EC-nn` */
  code: string;
  /** 历史符号码（日志检索用，不作分支依据） */
  name: string;
  /** 归属仓库分区 */
  owner: string;
  /** 允许的 HTTP 状态（至少一个；`[]` 表示端侧本地码，永不作为响应体出现） */
  httpStatus: number[];
  /** 携同一幂等键原地重试是否可能成功 */
  retryable: boolean;
  /** 端侧文案键 */
  messageKey: string;
  /** 处置：keep/rewrite/frozen/void/reserved/draft */
  disposition: string;
  /** 端侧本地码（`errors.yaml` `conventions.clientSideOnly`）：服务端返回即契约违规 */
  clientSideOnly: boolean;
  /** 符号名别名（#61：码值不动、符号名可加别名） */
  alias?: string;
}

/** 错误目录查询函数（DI seam，测试注入） */
export type ErrorCatalogLookup = (code: string) => ErrorCatalogEntry | undefined;

/**
 * 服务端时间戳（RFC 3339 UTC，毫秒精度）。
 *
 * @param now - 注入时钟（测试用）
 * @returns 形如 `2026-11-18T04:27:03.921Z`
 */
export function serverTimestamp(now: Date = new Date()): string {
  return now.toISOString();
}

/**
 * 成功信封。
 *
 * @param data - 业务载荷（必须是对象；标量请包一层）
 * @param context - 请求级上下文
 * @returns 成功信封
 */
export function okEnvelope<T extends Record<string, unknown>>(
  data: T,
  context: EnvelopeContext,
): Envelope<T> {
  return {
    code: OK_CODE,
    messageKey: OK_MESSAGE_KEY,
    message: null,
    data,
    traceId: context.traceId,
    requestId: envelopeRequestId(context.requestId),
    serverTime: context.serverTime ?? serverTimestamp(),
  };
}

/**
 * 错误信封。
 *
 * @param entry - 目录条目（决定 `code`/`messageKey`/`httpStatus`）
 * @param context - 请求级上下文
 * @param errorData - 分支诊断字段（无分支时省略）
 * @returns 错误信封
 */
export function failEnvelope(
  entry: ErrorCatalogEntry,
  context: EnvelopeContext,
  errorData?: ErrorData,
): Envelope<never> {
  return {
    code: entry.code,
    messageKey: entry.messageKey,
    message: null,
    data: errorData ?? null,
    traceId: context.traceId,
    requestId: envelopeRequestId(context.requestId),
    serverTime: context.serverTime ?? serverTimestamp(),
  };
}

/**
 * 解析错误目录条目；未登记一律降级为 `EC-901`（契约 C-02）。
 *
 * @param code - 期望的错误码
 * @param lookup - 目录查询函数
 * @returns 命中条目或 `EC-901` 兜底条目
 */
export function resolveCatalogEntry(code: string, lookup: ErrorCatalogLookup): ErrorCatalogEntry {
  const found = lookup(code);
  // 空号（`httpStatus: []`）、「保留不再返回」与端侧本地码（clientSideOnly）都必须降级，
  // 否则会把已废止语义或本不该出网的码重新暴露给端侧（EC-28 历史带 409，仅看
  // httpStatus 会误放行；EC-43 历史带 503，同理）。
  if (
    found &&
    found.httpStatus.length > 0 &&
    found.disposition !== "reserved" &&
    !found.clientSideOnly
  ) {
    return found;
  }
  const fallback = lookup(UNKNOWN_CODE_FALLBACK);
  if (!fallback) {
    // 目录本身损坏：保持可用的最小语义，避免 500 泄漏内部结构
    return {
      code: UNKNOWN_CODE_FALLBACK,
      name: "SERVICE-UNAVAILABLE",
      owner: "org",
      httpStatus: [503],
      retryable: true,
      messageKey: "error.serviceUnavailable",
      disposition: "keep",
      clientSideOnly: false,
    };
  }
  return fallback;
}

/**
 * 错误信封对应的 HTTP 状态（同码多状态时取首个，调用方可显式覆盖）。
 *
 * @param entry - 目录条目
 * @param override - 显式状态（用于 `EC-55` 的 409/422 分流）
 * @returns HTTP 状态码
 */
export function errorStatus(entry: ErrorCatalogEntry, override?: number): number {
  if (override !== undefined) return override;
  return entry.httpStatus[0] ?? 503;
}

/**
 * 把信封序列化为 HTTP 响应。
 *
 * @param envelope - 信封
 * @param status - HTTP 状态
 * @param headers - 附加响应头（如 `Content-Language`、`Retry-After`）
 * @returns 带 `no-store` 的 JSON 响应
 */
export function envelopeResponse(
  envelope: Envelope,
  status: number,
  headers: Record<string, string> = {},
): Response {
  const retryAfter = readRetryAfter(envelope);
  const bareRequestId = requestIdFromEnvelope(envelope.requestId) ?? envelope.requestId;
  return Response.json(envelope, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-request-id": bareRequestId,
      ...(retryAfter === undefined ? {} : { "retry-after": String(retryAfter) }),
      ...headers,
    },
  });
}

/**
 * 读取错误 `data.retryAfter`（成功信封返回 undefined）。
 *
 * @param envelope - 信封
 * @returns 重试秒数或 undefined
 */
export function readRetryAfter(envelope: Envelope): number | undefined {
  if (envelope.code === OK_CODE) return undefined;
  const data = jsonObject(envelope.data);
  if (!data) return undefined;
  return typeof data.retryAfter === "number" ? data.retryAfter : undefined;
}

/**
 * 校验错误 `data` 的互斥约束（`field` 与 `fields` 不得同时出现）。
 *
 * @param errorData - 待校验的错误数据
 * @returns 违规描述；合法返回 null
 */
export function validateErrorData(errorData: ErrorData): string | null {
  if (errorData.field !== undefined && errorData.fields !== undefined) {
    return "field 与 fields 互斥";
  }
  if (errorData.fields?.length === 0) {
    return "fields 不得为空数组";
  }
  if (errorData.retryAfter !== undefined) {
    const value = errorData.retryAfter;
    if (!Number.isInteger(value) || value < 0 || value > 604_800) {
      return "retryAfter 必须是 0~604800 的整数";
    }
  }
  return null;
}

/**
 * 信封顶层键集合（用于契约测试断言“不得出现第 8 个字段”）。
 */
export const ENVELOPE_KEYS = [
  "code",
  "messageKey",
  "message",
  "data",
  "traceId",
  "requestId",
  "serverTime",
] as const;
