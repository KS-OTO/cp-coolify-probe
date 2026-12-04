/**
 * 设备令牌签发与校验（不透明令牌，非 JWT）。
 *
 * 决策来源：`tasks/plan.md` P1-02 / `docs/requirements/app-v2-api-integration-plan.md`
 * D-04 —— 设备面由 CP 自签，令牌是 256-bit 随机串，库里只存 `sha256`：
 *
 * - **可即时吊销**：删/改一行即失效，不需要 `jti` 黑名单、JWKS 轮换或 KMS；
 * - **零信任泄露面**：日志与库中都不出现明文（`dst_` 前缀只出现在签发响应）；
 * - **写放大可控**：校验走进程内 LRU（60s / 20 万条），`last_seen_at` 按 24h
 *   粒度回写 —— 150k 设备 × 12 req/min 的心跳不会变成等比例写。
 *
 * @remarks 本模块不直接依赖 DB：`DeviceSessionStore` 由调用方注入（生产用
 * drizzle 实现，测试用内存实现），因此上述三条性质都能用纯函数级测试证明。
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 设备令牌前缀（便于日志脱敏与误用排查） */
export const DEVICE_TOKEN_PREFIX = "dst_";

/** 令牌字节数（256 bit → base64url 43 字符） */
const TOKEN_BYTES = 32;

/** 滑动有效期（90 天） */
export const SLIDING_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** `last_seen_at` 回写粒度（24h） */
export const TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** 进程内缓存 TTL */
export const CACHE_TTL_MS = 60 * 1000;

/** 进程内缓存条目上限 */
export const CACHE_MAX_ENTRIES = 200_000;

/** 会话记录（存储层最小字段集） */
export interface DeviceSessionRecord {
  tokenHash: string;
  deviceId: string;
  accountId: string | null;
  consentEpoch: number;
  slidingExpiresAt: Date;
  lastSeenAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
}

/** 存储端口（生产 = drizzle，测试 = 内存） */
export interface DeviceSessionStore {
  findByTokenHash: (tokenHash: string) => Promise<DeviceSessionRecord | null>;
  insert: (record: DeviceSessionRecord) => Promise<void>;
  touch: (tokenHash: string, at: Date) => Promise<void>;
  revoke: (tokenHash: string, reason: string, at: Date) => Promise<void>;
  /**
   * 吊销某设备全部未吊销会话（`suspend`/`remove`/`leave` 用）。
   *
   * @returns 实际吊销时刻；本就无有效会话返回 null
   */
  revokeAll: (deviceId: string, reason: string, at: Date) => Promise<Date | null>;
  /** 同步会话的同意纪元快照（同意写入成功后调用，不改令牌值） */
  setConsentEpoch: (tokenHash: string, epoch: number) => Promise<void>;
}

/** 校验通过后的主体 */
export interface DevicePrincipal {
  deviceId: string;
  accountId: string | null;
  consentEpoch: number;
  tokenHash: string;
}

/**
 * 令牌失效原因（`verify` 返回 null 后由上层解释，用于按 APP 契约分流错误码）。
 */
export interface DeviceTokenExplanation {
  /** `unknown` = 非本系统令牌或无法识别；`expired` = 滑动 TTL 到期；`revoked` = 已吊销 */
  status: "unknown" | "expired" | "revoked";
  /** 吊销原因（`suspended` / `removed` / `rotated` 等）；仅 `revoked` 有值 */
  reason: string | null;
}

/** 可注入的时钟与缓存参数（测试用） */
export interface DeviceTokenOptions {
  now?: () => Date;
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  touchIntervalMs?: number;
}

/** 计算令牌摘要（hex 64；唯一入库形态） */
export function hashDeviceToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * 生成新令牌。
 *
 * @returns 明文令牌（只回给端侧一次）与其摘要（入库）
 */
export function generateDeviceToken(): { token: string; tokenHash: string } {
  const token = `${DEVICE_TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString("base64url")}`;
  return { token, tokenHash: hashDeviceToken(token) };
}

/**
 * 常量时间比较两个摘要（防时序侧信道，长度不等直接 false）。
 *
 * @param a - 摘要 A
 * @param b - 摘要 B
 * @returns 是否相等
 */
export function safeHashEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * 设备令牌服务。
 */
export class DeviceTokenService {
  private readonly store: DeviceSessionStore;
  private readonly now: () => Date;
  private readonly cacheTtlMs: number;
  private readonly cacheMaxEntries: number;
  private readonly touchIntervalMs: number;
  /** LRU：Map 保序，命中后重插即最新 */
  private readonly cache = new Map<string, { record: DeviceSessionRecord; cachedAt: number }>();

  constructor(store: DeviceSessionStore, options: DeviceTokenOptions = {}) {
    this.store = store;
    this.now = options.now ?? (() => new Date());
    this.cacheTtlMs = options.cacheTtlMs ?? CACHE_TTL_MS;
    this.cacheMaxEntries = options.cacheMaxEntries ?? CACHE_MAX_ENTRIES;
    this.touchIntervalMs = options.touchIntervalMs ?? TOUCH_INTERVAL_MS;
  }

  /**
   * 签发与会话绑定，返回明文令牌（调用方只透出一次）。
   *
   * @param input - 设备与账号绑定信息
   * @returns 明文令牌与过期时间
   */
  async issue(input: {
    deviceId: string;
    accountId: string | null;
    consentEpoch?: number;
  }): Promise<{ token: string; expiresAt: Date }> {
    const at = this.now();
    const { token, tokenHash } = generateDeviceToken();
    const record: DeviceSessionRecord = {
      tokenHash,
      deviceId: input.deviceId,
      accountId: input.accountId,
      consentEpoch: input.consentEpoch ?? 0,
      slidingExpiresAt: new Date(at.getTime() + SLIDING_TTL_MS),
      lastSeenAt: at,
      revokedAt: null,
      revokedReason: null,
    };
    await this.store.insert(record);
    return { token, expiresAt: record.slidingExpiresAt };
  }

  /**
   * 校验令牌并返回主体；任何失效形态都返回 null（调用方统一回 401 `EC-04`）。
   *
   * @param token - 端侧携带的明文令牌
   * @returns 主体或 null
   */
  async verify(token: string): Promise<DevicePrincipal | null> {
    if (!token.startsWith(DEVICE_TOKEN_PREFIX)) return null;
    const tokenHash = hashDeviceToken(token);
    const at = this.now();
    const record = await this.load(tokenHash);
    if (!record) return null;
    if (record.revokedAt !== null) return null;
    if (record.slidingExpiresAt.getTime() <= at.getTime()) return null;

    if (shouldTouch(record.lastSeenAt, at, this.touchIntervalMs)) {
      record.lastSeenAt = at;
      await this.store.touch(tokenHash, at);
    }

    return {
      deviceId: record.deviceId,
      accountId: record.accountId,
      consentEpoch: record.consentEpoch,
      tokenHash,
    };
  }

  /**
   * 解释令牌为何不可用（只在 `verify` 返回 null 后调用）。
   *
   * @remarks 读取走同一 LRU，因此失败路径不会把「被吊销令牌」的心跳变成 DB 风暴；
   * 上层据 `status`/`reason` 产出 `EC-04 + data.hint`、`EC-30` 等契约错误。
   *
   * @param token - 端侧携带的明文令牌
   * @returns 失效原因
   */
  async explain(token: string): Promise<DeviceTokenExplanation> {
    if (!token.startsWith(DEVICE_TOKEN_PREFIX)) return { status: "unknown", reason: null };
    const record = await this.load(hashDeviceToken(token));
    if (record === null) return { status: "unknown", reason: null };
    if (record.revokedAt !== null) return { status: "revoked", reason: record.revokedReason };
    if (record.slidingExpiresAt.getTime() <= this.now().getTime()) {
      return { status: "expired", reason: null };
    }
    return { status: "unknown", reason: null };
  }

  /**
   * 吊销令牌（幂等；已吊销不重复写）。
   *
   * @param tokenHash - 令牌摘要
   * @param reason - 吊销原因
   */
  async revoke(tokenHash: string, reason: string): Promise<void> {
    this.cache.delete(tokenHash);
    await this.store.revoke(tokenHash, reason, this.now());
  }

  /**
   * 吊销某设备全部会话（`suspend`/`remove`/`leave`）。
   *
   * @remarks 缓存按键为令牌摘要，批量吊销无法逐个定位，因此整体清空——
   * 单进程缓存上限 1 万条，清空代价远低于「已吊销令牌仍被接受 60s」的风险。
   *
   * @param deviceId - 设备标识
   * @param reason - 吊销原因（`suspended` / `removed` / `left`）
   * @returns 吊销时刻；无有效会话返回 null
   */
  async revokeDevice(deviceId: string, reason: string): Promise<Date | null> {
    this.cache.clear();
    return this.store.revokeAll(deviceId, reason, this.now());
  }

  /**
   * 同步会话的同意纪元快照（同意写入成功后调用，不轮换令牌）。
   *
   * @param tokenHash - 令牌摘要
   * @param epoch - 新纪元（来自 `stats_consents`）
   */
  async syncConsentEpoch(tokenHash: string, epoch: number): Promise<void> {
    this.cache.delete(tokenHash);
    await this.store.setConsentEpoch(tokenHash, epoch);
  }

  /**
   * 读缓存或回源（缓存失效/未命中才打 DB）。
   *
   * @param tokenHash - 令牌摘要
   * @returns 会话记录或 null
   */
  private async load(tokenHash: string): Promise<DeviceSessionRecord | null> {
    const at = this.now();
    const cached = this.cache.get(tokenHash);
    if (cached !== undefined) {
      if (at.getTime() - cached.cachedAt < this.cacheTtlMs) {
        this.cache.delete(tokenHash);
        this.cache.set(tokenHash, cached);
        return cached.record;
      }
      this.cache.delete(tokenHash);
    }

    const record = await this.store.findByTokenHash(tokenHash);
    if (record === null) return null;

    this.cache.set(tokenHash, { record, cachedAt: at.getTime() });
    if (this.cache.size > this.cacheMaxEntries) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    return record;
  }
}

/**
 * 是否需要回写 `last_seen_at`（24h 节流）。
 *
 * @param lastSeenAt - 上次回写时间
 * @param now - 当前时间
 * @param intervalMs - 节流间隔
 * @returns 是否回写
 */
function shouldTouch(lastSeenAt: Date | null, now: Date, intervalMs: number): boolean {
  if (lastSeenAt === null) return true;
  return now.getTime() - lastSeenAt.getTime() >= intervalMs;
}
