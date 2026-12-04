/**
 * 设备域 App REST 实现（P1-04：匿名登记 / claim / 令牌轮换）。
 *
 * 三条通道各自的中间件：
 * - `register`：公开（无中间件），IP 频控 3 次/分钟 + `deviceProof` 自校验（TOFU）；
 * - `claim`：账号通道（复用 rule-data `appAuthMiddleware`，better-auth JWT）；
 * - `renew`：设备通道（`deviceAuthMiddleware`，Bearer `dst_…`）。
 */
import { ORPCError, implement } from "@orpc/server";

import { readStatsConsent, writeStatsConsent } from "@/data/consent";
import {
  claimDevice,
  DeviceDomainError,
  readDevice,
  recordHeartbeat,
  registerDevice,
  rotateDevicePublicKey,
} from "@/data/devices";
import { readBooleanFeatureFlags } from "@/data/feature-flags";
import { checkClockSkew, parseClientTimestamp } from "@/lib/contract/clock";
import { writeRateLimitHeaders } from "@/lib/contract/rate-limit";
import type { Context } from "@/server/context";

import { appAuthMiddleware } from "../rule-data/middleware";
import { resolveAccountId } from "./account-resolution";
import {
  canonicalConsentBody,
  canonicalRegisterBody,
  canonicalRenewBody,
} from "./canonical-bodies";
import { assertConsentRateLimit } from "./consent-rate-limit";
import { DEVICE_ERROR_CODES, deviceErrors, devicesContract } from "./contracts";
import { handleDeviceAction } from "./device-actions";
import { assertProof } from "./device-proof";
import { assertHeartbeatRateLimit } from "./heartbeat-rate-limit";
import { handleDeviceList } from "./list-handler";
import { deviceAuthMiddleware, deviceOrAccountAuthMiddleware } from "./middleware";
import { getDevicesRuntime } from "./runtime";

/** 登记频控（C-39：3 次/分钟/IP） */
const REGISTER_RATE_LIMIT = 3;
const REGISTER_WINDOW_MS = 60_000;
/** 进程内记录上限（防内存无界；P2 迁 Redis 后删除） */
const RECORD_MAX_ENTRIES = 10_000;
/** 心跳请求头：端侧时钟（RFC 3339 UTC，APP AP-27） */
const HEARTBEAT_TIMESTAMP_HEADER = "x-client-timestamp";
/** 心跳分钟幂等缓存上限（进程内；P2 迁 Redis 后删除） */
const HEARTBEAT_CACHE_MAX_ENTRIES = 5_000;
/** 默认最低支持版本码（APP 示例 20000；可经环境变量抬高） */
const DEFAULT_MIN_SUPPORTED_VERSION_CODE = 20_000;

/** 心跳响应（与契约 output 同形） */
interface HeartbeatResponse {
  serverTime: string;
  minSupportedVersionCode: number;
  featureFlags: Record<string, boolean>;
  pendingPolicy: { policyRevision: number; etag: string } | null;
  clockSkewSeconds: number;
}

/** 分钟幂等缓存：key = `deviceId:minute:body` */
const heartbeatCache = new Map<string, HeartbeatResponse>();

const registerBuckets = new Map<string, number[]>();

const publicImpl = implement(devicesContract).$context<Context>();
const accountImpl = implement(devicesContract).$context<Context>().use(appAuthMiddleware);
const deviceImpl = implement(devicesContract).$context<Context>().use(deviceAuthMiddleware);
const eitherImpl = implement(devicesContract)
  .$context<Context>()
  .use(deviceOrAccountAuthMiddleware);

/**
 * 登记频控（滑窗，进程内）：命中前后都写标准 `RateLimit-*`，命中时补 `Retry-After`。
 *
 * @param ip - 客户端 IP（`unknown` 时按同桶处理，仍然限流）
 * @param resHeaders - 响应头（插件缺失时安全跳过）
 * @param now - 当前时间（测试注入）
 * @throws {@link ORPCError} `RATE_LIMITED`
 */
function assertRegisterRateLimit(ip: string, resHeaders?: Headers, now = Date.now()): void {
  const hits = (registerBuckets.get(ip) ?? []).filter((at) => now - at < REGISTER_WINDOW_MS);
  if (hits.length >= REGISTER_RATE_LIMIT) {
    const oldest = hits[0] ?? now;
    const retryAfter = Math.max(1, Math.ceil((oldest + REGISTER_WINDOW_MS - now) / 1000));
    writeRateLimitHeaders(resHeaders, REGISTER_RATE_LIMIT, REGISTER_WINDOW_MS, now, 0, retryAfter);
    throw new ORPCError(DEVICE_ERROR_CODES.rateLimited, {
      message: deviceErrors[DEVICE_ERROR_CODES.rateLimited].message,
    });
  }
  hits.push(now);
  registerBuckets.set(ip, hits);
  writeRateLimitHeaders(
    resHeaders,
    REGISTER_RATE_LIMIT,
    REGISTER_WINDOW_MS,
    now,
    REGISTER_RATE_LIMIT - hits.length,
  );
  if (registerBuckets.size > RECORD_MAX_ENTRIES) {
    const oldest = registerBuckets.keys().next();
    if (!oldest.done) registerBuckets.delete(oldest.value);
  }
}

/**
 * 设备域错误 → oRPC 错误。
 *
 * @param error - 捕获的异常
 * @throws {@link ORPCError} 已映射的域错误；其他异常原样再抛
 */
function mapDeviceError(error: unknown): never {
  if (error instanceof DeviceDomainError) {
    switch (error.code) {
      case "NOT_FOUND":
        throw new ORPCError(DEVICE_ERROR_CODES.notFound, { message: error.message });
      case "DEVICE_STATE_FORBIDDEN":
        throw new ORPCError(DEVICE_ERROR_CODES.forbidden, { message: error.message });
      case "LINK_CONFLICT":
        throw new ORPCError(DEVICE_ERROR_CODES.conflict, { message: error.message });
    }
  }
  throw error;
}

/**
 * 执行设备域操作并归一错误。
 *
 * @param op - 设备域操作
 * @returns 操作结果
 */
async function runDeviceOp<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    return mapDeviceError(error);
  }
}

/**
 * 续期/换钥前置：令牌主体与路径设备一致 + 设备可续期。
 *
 * C-15：`removed` 与「不存在」逐字节同响应（404），暂停中 → 403。
 *
 * @param deviceId - 路径设备
 * @param principalDeviceId - 令牌主体设备
 * @returns 设备台账行
 * @throws {@link ORPCError} `EC-29` / `EC-30`
 */
async function requireRenewableDevice(deviceId: string, principalDeviceId: string) {
  // 跨设备/跨账号越权 → 403（EC-29 对位）
  if (principalDeviceId !== deviceId) {
    throw new ORPCError(DEVICE_ERROR_CODES.forbidden, {
      message: deviceErrors[DEVICE_ERROR_CODES.forbidden].message,
    });
  }
  const device = await readDevice(deviceId);
  if (device === null || device.status === "removed") {
    throw new ORPCError(DEVICE_ERROR_CODES.notFound, {
      message: deviceErrors[DEVICE_ERROR_CODES.notFound].message,
    });
  }
  if (device.status !== "active") {
    throw new ORPCError(DEVICE_ERROR_CODES.forbidden, {
      message: deviceErrors[DEVICE_ERROR_CODES.forbidden].message,
    });
  }
  return device;
}

/**
 * 续期/换钥的 `deviceProof` 校验（缺 proof 或公钥未登记时按场景收敛错误码）。
 *
 * @param input - 校验入参（`rotating` 决定失败码：换钥 403，普通续期 401）
 * @throws {@link ORPCError} `EC-29` / `EC-04` / `EC-98`
 */
function assertRenewProof(input: {
  deviceId: string;
  publicKeySpki: string | null;
  rotating: boolean;
  proof?: { nonce: string; timestamp: string; signature: string } | undefined;
  newPublicKey?: string | undefined;
}): void {
  if (input.proof === undefined || input.publicKeySpki === null) {
    const code = input.rotating ? DEVICE_ERROR_CODES.forbidden : DEVICE_ERROR_CODES.unauthorized;
    throw new ORPCError(code, { message: deviceErrors[code].message });
  }
  assertProof({
    method: "POST",
    path: `/api/v1/devices/${input.deviceId}/token:renew`,
    purpose: "devices:renew",
    body: canonicalRenewBody({ newPublicKey: input.newPublicKey }),
    publicKeySpki: input.publicKeySpki,
    proof: input.proof,
    invalidCode: input.rotating ? DEVICE_ERROR_CODES.forbidden : DEVICE_ERROR_CODES.unauthorized,
  });
}

/**
 * 心跳前置：设备必须存在且可用（removed 与不存在同 404，suspended 403）。
 *
 * @param deviceId - 令牌主体设备
 */
async function requireHeartbeatDevice(deviceId: string): Promise<void> {
  const device = await readDevice(deviceId);
  if (device === null || device.status === "removed") {
    throw new ORPCError(DEVICE_ERROR_CODES.notFound, {
      message: deviceErrors[DEVICE_ERROR_CODES.notFound].message,
    });
  }
  if (device.status !== "active") {
    throw new ORPCError(DEVICE_ERROR_CODES.forbidden, {
      message: deviceErrors[DEVICE_ERROR_CODES.forbidden].message,
    });
  }
}

/**
 * 读最低支持版本码（环境变量优先，非法值回落默认）。
 *
 * @returns 版本码
 */
function resolveMinSupportedVersionCode(): number {
  const raw = process.env.MIN_SUPPORTED_VERSION_CODE;
  if (raw === undefined) return DEFAULT_MIN_SUPPORTED_VERSION_CODE;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MIN_SUPPORTED_VERSION_CODE;
}

/**
 * 同意代次落后时关掉统计上行开关（APP 02 §3.6：不报错，只降开关）。
 *
 * @param flags - 库内开关快照
 * @param reported - 端侧镜像的同意代次（缺省表示未上报）
 * @param current - 服务端当前代次
 * @returns 可能被覆写的开关集合
 */
function applyConsentFlag(
  flags: Record<string, boolean>,
  reported: number | undefined,
  current: number,
): Record<string, boolean> {
  if (reported === undefined || reported >= current) return flags;
  return { ...flags, statsUplinkEnabled: false };
}

/**
 * 记入分钟幂等缓存（超限淘汰最旧）。
 *
 * @param key - 缓存键
 * @param response - 待复用响应
 */
function rememberHeartbeat(key: string, response: HeartbeatResponse): void {
  heartbeatCache.set(key, response);
  while (heartbeatCache.size > HEARTBEAT_CACHE_MAX_ENTRIES) {
    const oldest = heartbeatCache.keys().next();
    if (oldest.done) return;
    heartbeatCache.delete(oldest.value);
  }
}

/** 设备域 router */
export const devicesRouter = {
  list: eitherImpl.list.handler(({ context, input }) => handleDeviceList(context, input)),

  register: publicImpl.register.handler(async ({ context, input }) => {
    assertRegisterRateLimit(context.ip, context.resHeaders);
    assertProof({
      method: "POST",
      path: "/api/v1/devices/register",
      purpose: "devices:register",
      body: canonicalRegisterBody(input),
      publicKeySpki: input.publicKey,
      proof: input.deviceProof,
      invalidCode: DEVICE_ERROR_CODES.unauthorized,
    });

    const [device, runtime] = await Promise.all([
      registerDevice({
        platform: input.platform,
        appVersion: input.appVersion ?? null,
        deviceModel: input.deviceModel ?? null,
        deviceType: input.deviceType ?? null,
        deviceName: input.deviceName ?? null,
        publicKeySpki: input.publicKey,
      }),
      getDevicesRuntime(),
    ]);
    // 明文令牌只在本响应出现一次；库内仅有 sha256（device_sessions.token_hash）
    const { token, expiresAt } = await runtime.tokenService.issue({
      deviceId: device.deviceId,
      accountId: null,
    });
    return {
      deviceId: device.deviceId,
      deviceToken: { value: token, expiresAt: expiresAt.toISOString() },
      registeredAt: device.createdAt,
    };
  }),

  claim: accountImpl.claim.handler(async ({ context, input }) => {
    const accountId = resolveAccountId(context.app);
    const result = await runDeviceOp(() => claimDevice({ deviceId: input.deviceId, accountId }));
    // D-12：claim 是端侧唯一能拿到本地 accountId 的时机；一并回显 deviceId 免二次查询。
    return {
      accountId,
      deviceId: input.deviceId,
      joinedAt: result.joinedAt.toISOString(),
      reactivated: result.reactivated,
    };
  }),

  renew: deviceImpl.renew.handler(async ({ context, input }) => {
    const principal = context.device;
    const device = await requireRenewableDevice(input.deviceId, principal.deviceId);
    const nextKey = input.newPublicKey;
    const rotating = nextKey !== undefined && nextKey !== device.publicKeySpki;

    assertRenewProof({
      deviceId: input.deviceId,
      publicKeySpki: device.publicKeySpki,
      rotating,
      proof: input.deviceProof,
      newPublicKey: nextKey,
    });

    if (rotating && nextKey !== undefined) {
      await rotateDevicePublicKey({ deviceId: input.deviceId, publicKeySpki: nextKey });
    }

    const runtime = await getDevicesRuntime();
    // 先吊销后签发：`device_sessions_active_uidx`（每设备仅一条 active）不允许并存
    await runtime.tokenService.revoke(principal.tokenHash, "rotated");
    const { token, expiresAt } = await runtime.tokenService.issue({
      deviceId: input.deviceId,
      accountId: device.accountId,
      consentEpoch: principal.consentEpoch,
    });
    return { deviceToken: { value: token, expiresAt: expiresAt.toISOString() }, rotated: rotating };
  }),

  heartbeat: deviceImpl.heartbeat.handler(async ({ context, input }) => {
    const principal = context.device;
    const clientTimestamp = parseClientTimestamp(context.headers.get(HEARTBEAT_TIMESTAMP_HEADER));
    if (clientTimestamp === null) {
      throw new ORPCError(DEVICE_ERROR_CODES.malformed, {
        message: deviceErrors[DEVICE_ERROR_CODES.malformed].message,
        data: { field: "X-Client-Timestamp" },
      });
    }

    // 12 次/分钟/设备（APP API-62）：先限流再查缓存，重复请求同样计入额度
    assertHeartbeatRateLimit(principal.deviceId, Date.now(), context.resHeaders);

    // 偏差只回 clockSkewSeconds（不返回 EC-36）；状态校验先于缓存：removed 同分钟也 404（P1-9）
    const skew = checkClockSkew(clientTimestamp);
    await requireHeartbeatDevice(principal.deviceId);
    const cacheKey = `${principal.deviceId}:${Math.floor(Date.now() / 60_000)}:${JSON.stringify(input)}`;
    const cached = heartbeatCache.get(cacheKey);
    if (cached !== undefined) return cached;

    const now = new Date();
    await recordHeartbeat({
      deviceId: principal.deviceId,
      now,
      appVersion: input.appVersion,
      platform: input.platform,
      ...(input.deviceModel !== undefined ? { deviceModel: input.deviceModel } : {}),
      ...(input.deviceType !== undefined ? { deviceType: input.deviceType } : {}),
    });

    const featureFlags = applyConsentFlag(
      await readBooleanFeatureFlags(),
      input.statsConsentEpoch,
      principal.consentEpoch,
    );
    const response: HeartbeatResponse = {
      serverTime: now.toISOString(),
      minSupportedVersionCode: resolveMinSupportedVersionCode(),
      featureFlags,
      // 策略域（P2-07/T-13）落地前没有可下发对象：显式 null，避免假接口
      pendingPolicy: null,
      clockSkewSeconds: skew.skewSeconds,
    };
    rememberHeartbeat(cacheKey, response);
    return response;
  }),

  consent: deviceImpl.consent.handler(async ({ context, input }) => {
    const principal = context.device;
    // 10 次/分钟/设备（APP API-75 V-75-10）：先限流再查库，避免被重放放大
    assertConsentRateLimit(principal.deviceId, Date.now(), context.resHeaders);

    const device = await readDevice(principal.deviceId);
    if (device === null || device.status === "removed") {
      throw new ORPCError(DEVICE_ERROR_CODES.notFound, {
        message: deviceErrors[DEVICE_ERROR_CODES.notFound].message,
      });
    }
    if (device.status !== "active") {
      throw new ORPCError(DEVICE_ERROR_CODES.forbidden, {
        message: deviceErrors[DEVICE_ERROR_CODES.forbidden].message,
      });
    }
    if (device.publicKeySpki === null) {
      throw new ORPCError(DEVICE_ERROR_CODES.proofInvalid, {
        message: deviceErrors[DEVICE_ERROR_CODES.proofInvalid].message,
      });
    }

    assertProof({
      method: "PUT",
      path: "/api/v1/stats/consent",
      purpose: "stats:consent",
      body: canonicalConsentBody(input),
      publicKeySpki: device.publicKeySpki,
      proof: input.deviceProof,
      invalidCode: DEVICE_ERROR_CODES.proofInvalid,
    });

    const existing = await readStatsConsent(principal.deviceId);
    if (existing !== null && existing.consentEpoch !== principal.consentEpoch) {
      // V-75-06：令牌纪元与记录纪元不等 → 端侧需刷新令牌后重试
      throw new ORPCError(DEVICE_ERROR_CODES.consentRequired, {
        message: deviceErrors[DEVICE_ERROR_CODES.consentRequired].message,
        data: { reason: "epoch_stale" },
      });
    }

    const { record, changed } = await writeStatsConsent({
      deviceId: principal.deviceId,
      accountId: device.accountId,
      state: input.granted ? "granted" : "revoked",
      policyVersion: input.policyVersion,
      consentVersion: input.consentVersion,
      now: new Date(),
    });

    if (changed) {
      // 会话快照追上记录纪元：后续心跳与写入不再判 stale（不轮换令牌）
      const runtime = await getDevicesRuntime();
      await runtime.tokenService.syncConsentEpoch(principal.tokenHash, record.consentEpoch);
    }

    return {
      consentId: record.consentId,
      state: record.state,
      consentEpoch: record.consentEpoch,
      consentedAt: record.consentedAt.toISOString(),
      revokedAt: record.revokedAt === null ? null : record.revokedAt.toISOString(),
    };
  }),
  deviceAction: eitherImpl.deviceAction.handler(async ({ context, input }) =>
    handleDeviceAction(
      {
        deviceId: input.deviceId,
        action: input.action ?? "remove",
        releaseSlot: input.releaseSlot ?? true,
        ...(input.deviceProof === undefined ? {} : { deviceProof: input.deviceProof }),
        ...(input.resumeCode === undefined ? {} : { resumeCode: input.resumeCode }),
      },
      context,
    ),
  ),
};
