/**
 * 请求级关联 ID（D4 / P0-08）：路由上下文、审计钩子、响应头共用同一个值。
 *
 * - `requestId`：受控头 `X-Request-Id` 为 UUIDv7（外部约定，见
 *   `docs/audit/review-test.md` X-2）；非法或缺失时服务端生成 UUIDv7。
 *   UUIDv7 的时间前缀使审计列可按时间聚簇，替代原 UUIDv4。
 * - `traceId`：受控头 `X-Trace-Id` 为 32 位小写 hex；缺失时由 requestId
 *   去横线派生，保证两者同源、全链路可关联。
 * - 信封 body 的 `requestId` 带 `req_` 前缀（跨仓字段），响应头保持裸
 *   UUIDv7；`envelopeRequestId` / `requestIdFromEnvelope` 负责双向映射。
 *
 * Next.js Route Handler 的异步调用链可通过 AsyncLocalStorage 传递这两个 ID；
 * better-auth 钩子 / 审计写入拿不到 oRPC context 时，从本模块读取即可，
 * 避免每次生成多个互不关联的 ID。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";

import { decodeCrockford128, encodeCrockford128 } from "@/lib/contract/id";

/** 网关注入的请求 ID 头名 */
export const REQUEST_ID_HEADER = "x-request-id";

/** 网关注入的链路 ID 头名（APP `X-Trace-Id`） */
export const TRACE_ID_HEADER = "x-trace-id";

/** 信封 body 中 `requestId` 的前缀；响应头仍为裸 UUIDv7 */
export const ENVELOPE_REQUEST_ID_PREFIX = "req_";

/** 任意版本的规范 UUID（v4 网关头按兼容接受，避免丢失上游关联） */
const UUID_ANY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX32_PATTERN = /^[0-9a-f]{32}$/i;

interface RequestContextStore {
  requestId: string;
  traceId: string;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

/**
 * 生成 UUIDv7：高 48 位为 Unix 毫秒时间戳，版本号固定 7，variant 固定 `10xx`。
 *
 * @param now - 时间戳注入点（测试确定性用）
 * @returns 小写连字符形式的 UUIDv7
 */
export function generateRequestId(now: Date = new Date()): string {
  const ms = BigInt(now.getTime());
  const bytes = randomBytes(16);
  bytes[0] = Number((ms >> 40n) & 0xffn);
  bytes[1] = Number((ms >> 32n) & 0xffn);
  bytes[2] = Number((ms >> 24n) & 0xffn);
  bytes[3] = Number((ms >> 16n) & 0xffn);
  bytes[4] = Number((ms >> 8n) & 0xffn);
  bytes[5] = Number(ms & 0xffn);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * 由请求 ID 派生 32 位小写 hex 的 `traceId`。
 *
 * 与 `@/lib/http/contract-response` 的同名函数同口径：UUID 去横线即得 hex；
 * 非 UUID 形态（测试或代理注入）补零/截断，保证长度契约不破。
 */
export function traceIdFromRequestId(requestId: string): string {
  const hex = requestId.replaceAll("-", "").toLowerCase();
  if (HEX32_PATTERN.test(hex)) return hex;
  return (hex.replace(/[^0-9a-f]/g, "") + "0".repeat(32)).slice(0, 32);
}

/** 在请求上下文中执行（路由入口调用一次），同时固定 requestId 与 traceId。 */
export function runWithRequestId<T>(requestId: string, fn: () => T, traceId?: string): T {
  return storage.run({ requestId, traceId: traceId ?? traceIdFromRequestId(requestId) }, fn);
}

/** 当前异步上下文中的请求 ID（无上下文返回 undefined）。 */
export function currentRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

/** 当前异步上下文中的链路 ID（无上下文返回 undefined）。 */
export function currentTraceId(): string | undefined {
  return storage.getStore()?.traceId;
}

/**
 * 解析请求 ID：优先当前上下文，其次合法 `x-request-id`，最后生成 UUIDv7。
 *
 * 网关注入的 UUIDv7 原样复用（小写归一）；v4 等规范 UUID 按兼容接受，
 * 以免丢弃上游关联（审计列为 `uuid`，两者均可入库）。非法值一律生成新 UUIDv7。
 */
export function resolveRequestId(headers?: Headers | null): string {
  const contextual = currentRequestId();
  if (contextual) return contextual;
  const candidate = headers?.get(REQUEST_ID_HEADER)?.trim();
  if (candidate && UUID_ANY_PATTERN.test(candidate)) return candidate.toLowerCase();
  return generateRequestId();
}

/**
 * 解析链路 ID：优先当前上下文，其次合法 `x-trace-id`（32 hex），最后由请求 ID 派生。
 *
 * @param headers - 请求头
 * @param requestId - 已解析的请求 ID；显式传入可保证无受控头时两者同源
 */
export function resolveTraceId(headers?: Headers | null, requestId?: string): string {
  const contextual = currentTraceId();
  if (contextual) return contextual;
  const candidate = headers?.get(TRACE_ID_HEADER)?.trim();
  if (candidate && HEX32_PATTERN.test(candidate)) return candidate.toLowerCase();
  return traceIdFromRequestId(requestId ?? resolveRequestId(headers));
}

/**
 * 裸 UUIDv7 → 16 字节大端；非法形态返回 `null`。
 *
 * @param requestId - 裸 UUID 文本
 */
function uuidToBytes(requestId: string): Uint8Array | null {
  const hex = requestId.replaceAll("-", "");
  if (!HEX32_PATTERN.test(hex)) return null;
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/**
 * 16 字节大端 → 裸 UUID（小写带横线）。
 *
 * @param bytes - 16 字节
 */
function bytesToUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * 裸 UUIDv7 → 信封 body 的 `requestId`（跨仓字段 `req_` + 26 位 Crockford base32）。
 *
 * 与 `defs/id.json` 的 `^req_[0-9A-HJKMNP-TV-Z]{26}$` 对齐；受控头 `x-request-id`
 * 仍为裸 UUIDv7，两者经本函数与 `requestIdFromEnvelope` 双向映射（审查 X-2）。
 *
 * @param requestId - 裸 UUIDv7
 */
export function envelopeRequestId(requestId: string): string {
  const bytes =
    uuidToBytes(requestId) ?? createHash("sha256").update(requestId).digest().subarray(0, 16);
  return `${ENVELOPE_REQUEST_ID_PREFIX}${encodeCrockford128(bytes)}`;
}

/**
 * 从信封 `requestId` 还原裸 UUIDv7；前缀缺失或 base32 非法返回 `null`。
 *
 * @param value - 信封 body 的 `requestId`
 */
export function requestIdFromEnvelope(value: string): string | null {
  if (!value.startsWith(ENVELOPE_REQUEST_ID_PREFIX)) return null;
  const bytes = decodeCrockford128(value.slice(ENVELOPE_REQUEST_ID_PREFIX.length));
  return bytes ? bytesToUuid(bytes) : null;
}
