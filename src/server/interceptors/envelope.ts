/**
 * App 面契约闸门：版本头与 principal 认证失败的统一信封映射（P1-03）。
 *
 * 两条前置校验都在**进入 handler 之前**完成，避免每个 procedure 各自重复：
 * - `X-API-Version` 契约（plan `C-05`）：`/v1/**` 缺失或 `≠ 2` → `400 EC-54`
 *   （仅 `/api/v1/docs` 豁免：Scalar 页面不经 APP 客户端）。
 * - principal 认证失败（plan `C-11` / `C-15`）：映射 `EC-04` / `EC-30`，
 *   **不得**降级成匿名或 500。
 *
 * 映射表（逐条对齐 `docs/requirements/app-v2-api-integration-plan.md`）：
 *
 * | 失败语义 | 状态 | 码 | `data` |
 * | --- | --- | --- | --- |
 * | `unauthenticated` | 401 | `EC-04` | `hint?`（`device_required` 等） |
 * | `device-state` | 401 | `EC-04` | `hint: "deviceState"` |
 * | `store-timeout` | 401 | `EC-04` | `retryAfter`（同时写 `Retry-After` 头） |
 * | `device-not-found` | 404 | `EC-30` | 无（与设备不存在逐字节同响应） |
 *
 * @remarks 零外部依赖（除契约模块与 principal），可直接 `bun test`。
 */

import {
  envelopeResponse,
  errorStatus,
  failEnvelope,
  resolveCatalogEntry,
  type Envelope,
  type EnvelopeContext,
  type ErrorData,
} from "@/lib/contract/envelope";
import { lookupReturnableError } from "@/lib/contract/errors";
import { PrincipalAuthError } from "@/server/auth/principal";

/** 版本头名（APP `00_API需求总则.md:121`） */
export const API_VERSION_HEADER = "X-API-Version";

/** 唯一可接受的大版本（v2.0 客户端固定发送 `2`） */
export const REQUIRED_API_VERSION = "2";

/** 认证失败码：令牌缺失/无效/过期（`errors.yaml` EC-04） */
export const UNAUTHENTICATED_CODE = "EC-04";

/** 设备不存在或已移除（`errors.yaml` EC-30，C-15 同响应） */
export const DEVICE_NOT_FOUND_CODE = "EC-30";

/** 契约字段缺失或非法（`errors.yaml` EC-54） */
export const CONTRACT_FIELD_MISSING_CODE = "EC-54";

/** 版本头不合规的机器原因 */
export type ApiVersionFailure = "missing" | "mismatch";

/**
 * 版本头不合规。
 *
 * 单列一类而非复用 `PrincipalAuthError`：认证语义（401/404）与协议语义
 * （400）在排障与审计上必须可区分。
 */
export class ContractGateError extends Error {
  /** 失败原因：缺失 / 不匹配 */
  public readonly failure: ApiVersionFailure;

  /** 实际收到的版本值（缺失时为 `null`） */
  public readonly received: string | null;

  constructor(failure: ApiVersionFailure, received: string | null) {
    super(`X-API-Version ${failure}`);
    this.name = "ContractGateError";
    this.failure = failure;
    this.received = received;
  }
}

/**
 * 校验 `X-API-Version`。
 *
 * @param headers - 请求头
 * @throws `ContractGateError` 头缺失或被篡改
 */
export function assertApiVersion(headers: Headers): void {
  const received = headers.get(API_VERSION_HEADER);
  if (received === null || received.trim() === "") {
    throw new ContractGateError("missing", null);
  }
  if (received.trim() !== REQUIRED_API_VERSION) {
    throw new ContractGateError("mismatch", received.trim());
  }
}

/**
 * 版本头失败的 `400 EC-54` 响应。
 *
 * @param error - 闸门异常
 * @param context - 请求级上下文
 * @returns 统一信封响应（`data.fields[0].field = "X-API-Version"`）
 */
export function contractGateResponse(error: ContractGateError, context: EnvelopeContext): Response {
  const entry = resolveCatalogEntry(CONTRACT_FIELD_MISSING_CODE, lookupReturnableError);
  const data: ErrorData = {
    fields: [{ field: API_VERSION_HEADER, reason: error.failure }],
    ...(error.failure === "mismatch" ? { reason: "unsupported_version" } : {}),
  };
  const envelope = failEnvelope(entry, context, data);
  return envelopeResponse(envelope, errorStatus(entry), { "x-request-id": context.requestId });
}

/**
 * principal 认证失败的统一响应。
 *
 * @param error - principal 抛出的失败（`unauthenticated` / `device-state` /
 *   `store-timeout` / `device-not-found`）
 * @param context - 请求级上下文
 */
export function principalAuthResponse(
  error: PrincipalAuthError,
  context: EnvelopeContext,
): Response {
  const code = error.failure === "device-not-found" ? DEVICE_NOT_FOUND_CODE : UNAUTHENTICATED_CODE;
  const entry = resolveCatalogEntry(code, lookupReturnableError);
  const data: ErrorData = {
    ...(error.hint ? { hint: error.hint } : {}),
    ...(error.retryAfter !== undefined ? { retryAfter: error.retryAfter } : {}),
  };
  const envelope: Envelope = failEnvelope(
    entry,
    context,
    Object.keys(data).length > 0 ? data : undefined,
  );
  return envelopeResponse(envelope, errorStatus(entry), { "x-request-id": context.requestId });
}

/** 便于调用方判定：任意闸门异常 → 响应 */
export function gateResponseFor(error: unknown, context: EnvelopeContext): Response | null {
  if (error instanceof ContractGateError) return contractGateResponse(error, context);
  if (error instanceof PrincipalAuthError) return principalAuthResponse(error, context);
  return null;
}
