/**
 * 设备动作（APP API-61 `DELETE /v1/devices/{deviceId}`，C-14/C-20/C-43/C-49）。
 *
 * 四个动作共用一条端点：`remove`（释放额度）/ `suspend`（保留席位 + 一次性自救码）/
 * `resume`（新签令牌）/ `leave`（子设备自行退出）。双通道由令牌前缀确定性分派：
 * `dst_` → 子设备（仅本人 `resume`/`leave`），其余 → 主控账号令牌。
 *
 * @remarks 安全约束：
 * - 越权与不存在同响应（404 `EC-30`），不区分「无此设备」与「非你的设备」；
 * - 主控 `remove` 自己 403 `EC-31`、主控 `leave` 403 `EC-29`（APP `02:186-194`）；
 * - 账号通道三个动作（`suspend`/`remove`/`resume`）强制 `deviceProof`（purpose `devices:manage`，
 *   由调用者自身设备私钥签名，`#63` 2026-11-21 APP 选定 C），缺证明 422 `EC-55`；
 * - `resumeCode` / `deviceToken` 明文**只在首次响应出现**，幂等重放返回 `replayed=true`
 *   且两者为 null —— 一次性材料不落幂等键表，避免 24h 明文库存。
 */
import { createHash, randomBytes } from "node:crypto";

import { ORPCError } from "@orpc/server";

import type { DbClient } from "@/data/client";
import { readStatsConsent } from "@/data/consent";
import {
  clearResumeCode,
  closeAccountLink,
  readDeviceLifecycle,
  transitionDeviceStatus,
  writeResumeCode,
  type DeviceLifecycleRecord,
} from "@/data/devices";
import { IdempotencyDomainError, runIdempotent } from "@/data/idempotency";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { isUuidV7, readIdempotencyKey } from "@/lib/contract/idempotency";
import type { DevicePrincipal } from "@/server/auth/device-token";
import type { Context } from "@/server/context";

import type { AppAuthContext } from "../rule-data/app-auth";
import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";
import { forbidden, invalidField, notFound, resumeCodeExpired } from "./device-action-errors";
import { assertDeviceActionRateLimit } from "./device-action-rate-limit";
import { assertProof } from "./device-proof";
import { getDevicesRuntime } from "./runtime";

/** 动作枚举（缺省 `remove`） */
export type DeviceAction = "remove" | "suspend" | "resume" | "leave";

/** 请求入参（已由契约校验） */
export interface DeviceActionRequest {
  deviceId: string;
  action: DeviceAction;
  releaseSlot: boolean;
  deviceProof?: { nonce: string; timestamp: string; signature: string };
  resumeCode?: string;
}

/** 响应体（`resumeCode`/`deviceToken` 仅首次出现） */
export interface DeviceActionResponse {
  status: "active" | "suspended" | "removed";
  removed: boolean;
  sessionRevokedAt: string | null;
  resumeCode: string | null;
  deviceToken: { value: string; expiresAt: string } | null;
  releasedSlot: boolean;
  replayed: boolean;
  effectiveAt: string;
}

/** 双通道上下文（恰好一路非空） */
export interface DeviceActionContext extends Context {
  device: DevicePrincipal | null;
  app: AppAuthContext | null;
}

/** 幂等键作用域端点标识 */
const ENDPOINT = "DELETE /api/v1/devices/{deviceId}";

/** 自救码有效期（APP `02:213`） */
const RESUME_CODE_TTL_MS = 24 * 60 * 60 * 1000;

/** 自救码明文前缀 */
const RESUME_CODE_PREFIX = "rc_";

/**
 * 计算幂等请求指纹。
 *
 * @param request - 规范化后的动作请求
 * @returns sha256 hex
 */
function fingerprint(request: DeviceActionRequest): string {
  const canonical = JSON.stringify({
    action: request.action,
    deviceId: request.deviceId,
    releaseSlot: request.releaseSlot,
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * 读取并校验幂等键（缺失或非 UUIDv7 → 422 `EC-55`）。
 *
 * @param headers - 请求头
 * @returns 小写幂等键
 */
function requireIdempotencyKey(headers: Headers): string {
  const key = readIdempotencyKey(headers);
  if (key === null || !isUuidV7(key)) throw invalidField("Idempotency-Key");
  return key;
}

/**
 * 生成自救码明文与其哈希。
 *
 * @returns 明文（只回端侧一次）与入库哈希
 */
function generateResumeCode(): { code: string; hash: string } {
  const code = `${RESUME_CODE_PREFIX}${randomBytes(18).toString("base64url")}`;
  return { code, hash: createHash("sha256").update(code, "utf8").digest("hex") };
}

/** 调用者主体（设备通道或账号通道） */
type Caller =
  | { kind: "device"; deviceId: string }
  | { kind: "account"; accountId: string; deviceId: string | null };

/**
 * 解析调用者主体。
 *
 * @param context - 双通道上下文
 * @returns 通道类型与主体标识
 * @throws {@link ORPCError} 401 `EC-03`：两路皆空
 */
async function resolveCaller(context: DeviceActionContext): Promise<Caller> {
  if (context.device !== null) {
    return { kind: "device", deviceId: context.device.deviceId };
  }
  const app = context.app;
  if (app === null) {
    throw new ORPCError(DEVICE_ERROR_CODES.notAuthenticated, {
      message: deviceErrors[DEVICE_ERROR_CODES.notAuthenticated].message,
    });
  }
  const accountId = app.userId;
  return { kind: "account", accountId, deviceId: app.deviceId };
}

/**
 * 鉴权矩阵（APP `02:183-195`）。
 *
 * @param request - 动作请求
 * @param lifecycle - 目标设备
 * @param caller - 调用者主体
 * @throws {@link ORPCError} 403 `EC-29`/`EC-31`、404 `EC-30`
 */
function assertAuthorized(
  request: DeviceActionRequest,
  lifecycle: DeviceLifecycleRecord,
  caller: Caller,
): void {
  if (caller.kind === "device") {
    if (request.deviceId !== caller.deviceId) throw forbidden();
    if (request.action !== "resume" && request.action !== "leave") throw forbidden();
    return;
  }
  if (lifecycle.accountId !== caller.accountId) throw notFound();
  if (request.action === "leave") throw forbidden();
  if (request.action === "remove" && caller.deviceId === request.deviceId) {
    throw new ORPCError(DEVICE_ERROR_CODES.removeSelfForbidden, {
      message: deviceErrors[DEVICE_ERROR_CODES.removeSelfForbidden].message,
    });
  }
}

/**
 * 校验自救码与私钥证明（仅子设备 `resume`）。
 *
 * @param request - 动作请求
 * @param lifecycle - 目标设备
 * @param now - 服务端时间
 * @throws {@link ORPCError} 422 `EC-55`（材料缺失/自救码不符）、410 `EC-903`（自救码已过期）、422 `EC-59`（签名失败）
 */
function assertResumeEvidence(
  request: DeviceActionRequest,
  lifecycle: DeviceLifecycleRecord,
  now: Date,
): void {
  const proof = request.deviceProof;
  const code = request.resumeCode;
  if (proof === undefined || code === undefined) throw invalidField("deviceProof");
  const expected = lifecycle.resumeCodeHash;
  const expiresAt = lifecycle.resumeCodeExpiresAt;
  if (expected === null) throw invalidField("resumeCode");
  if (expiresAt !== null && expiresAt.getTime() <= now.getTime()) throw resumeCodeExpired();
  const actual = createHash("sha256").update(code, "utf8").digest("hex");
  if (actual !== expected) throw invalidField("resumeCode");
  if (lifecycle.publicKeySpki === null) throw invalidField("deviceProof");
  assertProof({
    method: "DELETE",
    path: `/api/v1/devices/${request.deviceId}`,
    purpose: "devices:resume",
    body: "",
    publicKeySpki: lifecycle.publicKeySpki,
    proof,
    invalidCode: DEVICE_ERROR_CODES.proofInvalid,
  });
}

/**
 * 账号通道管理动作的私钥证明（`#63`，purpose `devices:manage`）。
 *
 * 协议：`CP-DEVPROOF-v1` 7 行 canonical（`DELETE /api/v1/devices/{deviceId}`、空 body），
 * 由**调用者自身设备**私钥签名（令牌内的 `app.deviceId`），`#63` 2026-11-21 APP 选定 C。
 * 缺证明即等于「持有账号令牌即可接管设备」，故账号通道的三个动作强制验签。
 *
 * @param request - 动作请求
 * @param caller - 调用者主体
 * @throws {@link ORPCError} 422 `EC-55`（缺 proof / 调用者设备未登记公钥）、`EC-59`（签名失败）
 */
async function assertManageProof(request: DeviceActionRequest, caller: Caller): Promise<void> {
  if (caller.kind !== "account") return;
  const proof = request.deviceProof;
  if (proof === undefined) throw invalidField("deviceProof");
  const callerDeviceId = caller.deviceId;
  if (callerDeviceId === null) throw invalidField("deviceProof");
  const callerDevice = await readDeviceLifecycle(callerDeviceId);
  if (callerDevice?.publicKeySpki == null) throw invalidField("deviceProof");
  assertProof({
    method: "DELETE",
    path: `/api/v1/devices/${request.deviceId}`,
    purpose: "devices:manage",
    body: "",
    publicKeySpki: callerDevice.publicKeySpki,
    proof,
    invalidCode: DEVICE_ERROR_CODES.proofInvalid,
  });
}

/**
 * 写审计（失败静默，由 `writeOperationAudit` 自身兜底）。
 *
 * @param request - 动作请求
 * @param caller - 调用者主体
 * @param now - 服务端时间
 */
async function writeActionAudit(
  request: DeviceActionRequest,
  caller: Caller,
  now: Date,
): Promise<void> {
  await writeOperationAudit({
    action: `device.${request.action}`,
    resource: "device",
    targetId: request.deviceId,
    summary: `设备动作 ${request.action}（${request.deviceId}）`,
    actorRole: caller.kind === "device" ? "app-device" : "app-account",
    status: "success",
    metadata: { effectiveAt: now.toISOString() },
  });
}

/**
 * 动作后的基础响应体（一次性材料为 null）。
 *
 * @param now - 服务端时间
 * @returns 基础响应体
 */
function baseResponse(now: Date): DeviceActionResponse {
  return {
    status: "active",
    removed: false,
    sessionRevokedAt: null,
    resumeCode: null,
    deviceToken: null,
    releasedSlot: false,
    replayed: false,
    effectiveAt: now.toISOString(),
  };
}

/**
 * 执行 `suspend`。
 *
 * @param request - 动作请求
 * @param now - 服务端时间
 * @param client - 事务客户端
 * @returns 响应体（自救码由调用方补入）
 */
async function suspend(
  request: DeviceActionRequest,
  now: Date,
  client: DbClient,
): Promise<DeviceActionResponse> {
  await transitionDeviceStatus({
    deviceId: request.deviceId,
    from: ["active"],
    to: "suspended",
    releaseSlot: false,
    now,
    client,
  });
  const runtime = await getDevicesRuntime();
  const revokedAt = await runtime.tokenService.revokeDevice(request.deviceId, "suspended");
  return {
    ...baseResponse(now),
    status: "suspended",
    sessionRevokedAt: revokedAt?.toISOString() ?? null,
  };
}

/**
 * 执行 `resume`。
 *
 * @param request - 动作请求
 * @param lifecycle - 目标设备
 * @param caller - 调用者主体
 * @param now - 服务端时间
 * @param client - 事务客户端
 * @returns 响应体（新令牌由调用方补入）
 */
async function resume(
  request: DeviceActionRequest,
  lifecycle: DeviceLifecycleRecord,
  caller: Caller,
  now: Date,
  client: DbClient,
): Promise<DeviceActionResponse> {
  if (caller.kind === "device") assertResumeEvidence(request, lifecycle, now);
  await transitionDeviceStatus({
    deviceId: request.deviceId,
    from: ["suspended"],
    to: "active",
    releaseSlot: false,
    now,
    client,
  });
  await clearResumeCode({ deviceId: request.deviceId, now, client });
  return { ...baseResponse(now), status: "active" };
}

/**
 * 执行 `remove` / `leave`。
 *
 * @param request - 动作请求
 * @param now - 服务端时间
 * @param client - 事务客户端
 * @returns 响应体
 */
async function removeOrLeave(
  request: DeviceActionRequest,
  now: Date,
  client: DbClient,
): Promise<DeviceActionResponse> {
  const leaving = request.action === "leave";
  await transitionDeviceStatus({
    deviceId: request.deviceId,
    from: ["active", "suspended"],
    to: "removed",
    releaseSlot: request.releaseSlot,
    now,
    client,
  });
  await closeAccountLink({
    deviceId: request.deviceId,
    to: leaving ? "left" : "removed",
    now,
    client,
  });
  const runtime = await getDevicesRuntime();
  const revokedAt = await runtime.tokenService.revokeDevice(
    request.deviceId,
    leaving ? "left" : "removed",
  );
  return {
    ...baseResponse(now),
    status: "removed",
    removed: true,
    releasedSlot: request.releaseSlot,
    sessionRevokedAt: revokedAt?.toISOString() ?? null,
  };
}

/**
 * 分派动作（事务内执行）。
 *
 * @param request - 动作请求
 * @param lifecycle - 目标设备
 * @param caller - 调用者主体
 * @param now - 服务端时间
 * @param client - 事务客户端
 * @returns 基础响应体
 */
async function applyAction(
  request: DeviceActionRequest,
  lifecycle: DeviceLifecycleRecord,
  caller: Caller,
  now: Date,
  client: DbClient,
): Promise<DeviceActionResponse> {
  if (request.action === "suspend") return suspend(request, now, client);
  if (request.action === "resume") return resume(request, lifecycle, caller, now, client);
  return removeOrLeave(request, now, client);
}

/**
 * 签发恢复后的设备令牌（继承同意纪元快照）。
 *
 * @param deviceId - 设备标识
 * @param accountId - 绑定账号（无绑定为 null）
 * @returns 明文令牌与过期时间
 */
async function issueResumedToken(
  deviceId: string,
  accountId: string | null,
): Promise<{ value: string; expiresAt: string }> {
  const [consent, runtime] = await Promise.all([readStatsConsent(deviceId), getDevicesRuntime()]);
  const issued = await runtime.tokenService.issue({
    deviceId,
    accountId,
    consentEpoch: consent?.consentEpoch ?? 0,
  });
  return { value: issued.token, expiresAt: issued.expiresAt.toISOString() };
}

/**
 * 设备动作处理入口。
 *
 * @param input - 请求入参
 * @param context - 双通道上下文
 * @returns 动作结果
 * @throws {@link ORPCError} 契约错误（404/403/422/409/429）
 */
export async function handleDeviceAction(
  input: DeviceActionRequest,
  context: DeviceActionContext,
): Promise<DeviceActionResponse> {
  const now = new Date();
  const idempotencyKey = requireIdempotencyKey(context.headers);
  const lifecycle = await readDeviceLifecycle(input.deviceId);
  if (lifecycle === null || lifecycle.status === "removed") throw notFound();
  const caller = await resolveCaller(context);
  assertAuthorized(input, lifecycle, caller);

  const subject = caller.kind === "device" ? `dev:${caller.deviceId}` : `acct:${caller.accountId}`;
  assertDeviceActionRateLimit(subject, now.getTime(), context.resHeaders);
  await assertManageProof(input, caller);

  let issuedResumeCode: string | null = null;
  let result: DeviceActionResponse;

  try {
    const executed = await runIdempotent({
      scope: subject,
      endpoint: ENDPOINT,
      key: idempotencyKey,
      requestHash: fingerprint(input),
      now,
      run: async (client) => {
        const body = await applyAction(input, lifecycle, caller, now, client);
        if (input.action === "suspend") {
          const generated = generateResumeCode();
          issuedResumeCode = generated.code;
          await writeResumeCode({
            deviceId: input.deviceId,
            hash: generated.hash,
            expiresAt: new Date(now.getTime() + RESUME_CODE_TTL_MS),
            now,
            client,
          });
        }
        return { code: "OK", body };
      },
    });
    result = { ...executed.body, replayed: executed.replayed };
    if (executed.replayed) issuedResumeCode = null;
  } catch (error) {
    if (error instanceof IdempotencyDomainError) {
      throw new ORPCError(DEVICE_ERROR_CODES.replay, {
        message: deviceErrors[DEVICE_ERROR_CODES.replay].message,
      });
    }
    throw error;
  }

  await writeActionAudit(input, caller, now);

  if (input.action === "resume" && !result.replayed) {
    const deviceToken = await issueResumedToken(input.deviceId, lifecycle.accountId);
    return { ...result, deviceToken };
  }

  return { ...result, resumeCode: issuedResumeCode };
}
