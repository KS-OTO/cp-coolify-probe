/**
 * 设备台账数据访问（`devices` / `device_account_links`，P1-04）。
 *
 * 语义边界（`docs/requirements/app-v2-api-integration-plan.md` C-15/C-16/C-39）：
 * - 一台设备同一时刻只有一条 `active` 关联，历史行保留（`status=left`）；
 * - `removed` 与「不存在」同响应（EC-30 语义），由调用方统一映射 404。
 */
import "server-only";
import { and, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { db } from "@/db";
import { deviceAccountLinks, devices, type DeviceType } from "@/db/schema/devices";
import { prefixedId } from "@/lib/contract/id";

/** 设备状态（与 `devices.status` 同集合；未知值按 `removed` 收敛为拒绝） */
export type DeviceStatus = "active" | "suspended" | "removed";

/** 设备台账读模型（不含令牌材料） */
export interface DeviceRecord {
  /** 设备标识（`dev_` + 26 位 Crockford ULID） */
  deviceId: string;
  /** 归属账号（匿名登记为 null） */
  accountId: string | null;
  /** 端侧可读名称 */
  name: string;
  /** 平台枚举值 */
  platform: string;
  /** `master` / `member` */
  role: string;
  /** 台账状态 */
  status: DeviceStatus;
  /** `deviceProof` 验签公钥（SPKI base64） */
  publicKeySpki: string | null;
  /** 登记时间 */
  createdAt: Date;
}

/** 匿名登记入参 */
export interface RegisterDeviceInput {
  /** 平台枚举值（`android`/`ios`/`ohos`/`windows`/`macos`/`linux`） */
  platform: string;
  /** 上报的 APP 版本（可空） */
  appVersion: string | null;
  /** 设备型号（可空；旧客户端不传） */
  deviceModel?: string | null;
  /** 设备类型（可空；旧客户端不传） */
  deviceType?: DeviceType | null;
  /** 端侧可读名称（可空 → 平台派生默认名） */
  deviceName: string | null;
  /** 登记公钥（SPKI base64，TOFU） */
  publicKeySpki: string;
}

/** 匿名登记结果 */
export interface RegisteredDevice {
  /** 设备标识 */
  deviceId: string;
  /** 登记时间（ISO 8601） */
  createdAt: string;
}

/** claim 入参 */
export interface ClaimDeviceInput {
  /** 设备标识 */
  deviceId: string;
  /** 本地账号标识（`users.id`） */
  accountId: string;
}

/** claim 结果 */
export interface ClaimDeviceResult {
  /** 关联建立时间（幂等重复 claim 返回首次值） */
  joinedAt: Date;
  /** 是否由历史关联重新激活 */
  reactivated: boolean;
}

/** 设备域错误码（procedure 层映射为 oRPC 错误 → HTTP 状态） */
export type DeviceDomainCode = "NOT_FOUND" | "DEVICE_STATE_FORBIDDEN" | "LINK_CONFLICT";

/** 设备域业务错误 */
export class DeviceDomainError extends Error {
  /** 错误码 */
  readonly code: DeviceDomainCode;

  /**
   * @param code - 域错误码
   * @param message - 已模糊化的对外消息
   */
  constructor(code: DeviceDomainCode, message: string) {
    super(message);
    this.name = "DeviceDomainError";
    this.code = code;
  }
}

/** 默认设备名上限（契约 1~32 码点） */
const MAX_DEVICE_NAME_LENGTH = 32;

/**
 * 状态收敛：未知值按 `removed` 处理（拒绝而非放行，fail-closed）。
 *
 * @param value - 数据库原始字符串
 * @returns 收敛后的状态
 */
function toStatus(value: string): DeviceStatus {
  if (value === "active" || value === "suspended") return value;
  return "removed";
}

/**
 * 匿名登记设备（不建关联、不占账号席位）。
 *
 * @param input - 平台、版本、名称、公钥
 * @returns 设备标识与登记时间
 */
export async function registerDevice(input: RegisterDeviceInput): Promise<RegisteredDevice> {
  const at = new Date();
  const deviceId = prefixedId("device");
  const fallbackName = `${input.platform}-device`;
  const name =
    input.deviceName === null ? fallbackName : input.deviceName.slice(0, MAX_DEVICE_NAME_LENGTH);

  await db.insert(devices).values({
    deviceId,
    name,
    platform: input.platform,
    appVersion: input.appVersion,
    deviceModel: input.deviceModel ?? null,
    deviceType: input.deviceType ?? null,
    publicKeySpki: input.publicKeySpki,
    role: "member",
    status: "active",
    createdAt: at,
    updatedAt: at,
  });

  return { deviceId, createdAt: at.toISOString() };
}

/**
 * 读设备台账（不含令牌材料）。
 *
 * @param deviceId - 设备标识
 * @returns 台账行或 null
 */
export async function readDevice(deviceId: string): Promise<DeviceRecord | null> {
  const rows = await db
    .select({
      deviceId: devices.deviceId,
      accountId: devices.accountId,
      name: devices.name,
      platform: devices.platform,
      role: devices.role,
      status: devices.status,
      publicKeySpki: devices.publicKeySpki,
      createdAt: devices.createdAt,
    })
    .from(devices)
    .where(eq(devices.deviceId, deviceId))
    .limit(1);
  const row = rows[0];
  if (row === undefined) return null;
  return { ...row, status: toStatus(row.status) };
}

/**
 * 登录后认领匿名设备（幂等，单事务 + 行锁）。
 *
 * 分支：不存在/已移除 → `NOT_FOUND`；暂停 → `DEVICE_STATE_FORBIDDEN`；
 * 已绑定本账号 → 返回首次 `joinedAt`；已绑定其他账号 → `LINK_CONFLICT`；
 * 无 active 关联 → 新建（历史有关联则 `reactivated=true`）。
 *
 * @param input - 设备标识与本地账号标识
 * @returns 关联时间与是否重新激活
 * @throws {@link DeviceDomainError} 设备不存在/状态不允许/已被其他账号绑定
 */
export async function claimDevice(input: ClaimDeviceInput): Promise<ClaimDeviceResult> {
  return db.transaction(async (tx) => {
    const locked = await tx
      .select({ status: devices.status })
      .from(devices)
      .where(eq(devices.deviceId, input.deviceId))
      .for("update");
    const device = locked[0];
    if (device === undefined || toStatus(device.status) === "removed") {
      throw new DeviceDomainError("NOT_FOUND", "设备不存在");
    }
    if (toStatus(device.status) !== "active") {
      throw new DeviceDomainError("DEVICE_STATE_FORBIDDEN", "设备状态不允许该操作");
    }

    const links = await tx
      .select({
        accountId: deviceAccountLinks.accountId,
        status: deviceAccountLinks.status,
        joinedAt: deviceAccountLinks.joinedAt,
      })
      .from(deviceAccountLinks)
      .where(eq(deviceAccountLinks.deviceId, input.deviceId));

    const active = links.find((link) => link.status === "active");
    if (active !== undefined) {
      if (active.accountId !== input.accountId) {
        throw new DeviceDomainError("LINK_CONFLICT", "设备已被其他账号绑定");
      }
      return { joinedAt: active.joinedAt, reactivated: false };
    }

    const at = new Date();
    await tx.insert(deviceAccountLinks).values({
      linkId: prefixedId("link"),
      deviceId: input.deviceId,
      accountId: input.accountId,
      status: "active",
      joinedVia: "claim",
      joinedAt: at,
    });
    await tx
      .update(devices)
      .set({ accountId: input.accountId, lastSeenAt: at, updatedAt: at })
      .where(eq(devices.deviceId, input.deviceId));

    return { joinedAt: at, reactivated: links.length > 0 };
  });
}

/**
 * 轮换登记公钥（仅换钥路径调用；凭旧私钥签名由 procedure 层先验）。
 *
 * @param input - 设备标识与新公钥
 */
export async function rotateDevicePublicKey(input: {
  deviceId: string;
  publicKeySpki: string;
}): Promise<void> {
  await db
    .update(devices)
    .set({ publicKeySpki: input.publicKeySpki, updatedAt: new Date() })
    .where(eq(devices.deviceId, input.deviceId));
}

/**
 * 按账号读 active 关联数（席位/额度口径，P1-09 复用）。
 *
 * @param accountId - 本地账号标识
 * @returns active 关联条数
 */
export async function countActiveLinks(accountId: string): Promise<number> {
  const rows = await db
    .select({ linkId: deviceAccountLinks.linkId })
    .from(deviceAccountLinks)
    .where(
      and(eq(deviceAccountLinks.accountId, accountId), eq(deviceAccountLinks.status, "active")),
    );
  return rows.length;
}

/** `last_seen_at` 回写粒度（24h；心跳只写 `last_heartbeat_at`，见 C-21） */

/**
 * 按账号读 active 设备数（统计视角 `deviceCount`，非席位口径）。
 *
 * @param accountId - 本地账号标识
 * @returns active 设备条数
 */
export async function countAccountDevices(accountId: string): Promise<number> {
  const rows = await db
    .select({ deviceId: devices.deviceId })
    .from(devices)
    .where(and(eq(devices.accountId, accountId), eq(devices.status, "active")));
  return rows.length;
}

/**
 * 列出账号下全部未移除设备（删除统计行用，含已暂停）。
 *
 * @param accountId - 本地账号标识
 * @returns 设备标识列表
 */
export async function listAccountDeviceIds(accountId: string): Promise<string[]> {
  const rows = await db
    .select({ deviceId: devices.deviceId })
    .from(devices)
    .where(and(eq(devices.accountId, accountId), ne(devices.status, "removed")));
  return rows.map((row) => row.deviceId);
}
export const LAST_SEEN_REFRESH_MS = 24 * 60 * 60 * 1000;

/** 心跳写入入参 */
export interface HeartbeatWriteInput {
  /** 设备标识（取自令牌，不接受请求体指定） */
  deviceId: string;
  /** 服务端当前时间 */
  now: Date;
  /** 最近上报的 APP 版本（可选） */
  appVersion?: string | null;
  /** 平台（可选） */
  platform?: string | undefined;
  /** 设备型号（可选，旧客户端不传） */
  deviceModel?: string | null;
  /** 设备类型（可选，旧客户端不传） */
  deviceType?: DeviceType | null;
}

/**
 * 记录心跳：`last_heartbeat_at` 每次写，`last_seen_at` 按 24h 粒度写。
 *
 * @remarks 两条 update 分开执行是刻意的：心跳 12/min × 15 万设备若每次都动
 * `last_seen_at`，会把「在线状态」变成等比例写放大（C-21/C-41）。
 *
 * @param input - 设备标识与服务端时间
 */
export async function recordHeartbeat(input: HeartbeatWriteInput): Promise<void> {
  await db
    .update(devices)
    .set({
      lastHeartbeatAt: input.now,
      ...(input.appVersion !== undefined ? { appVersion: input.appVersion } : {}),
      ...(input.platform !== undefined ? { platform: input.platform } : {}),
      ...(input.deviceModel !== undefined ? { deviceModel: input.deviceModel } : {}),
      ...(input.deviceType !== undefined ? { deviceType: input.deviceType } : {}),
      updatedAt: input.now,
    })
    .where(eq(devices.deviceId, input.deviceId));

  const cutoff = new Date(input.now.getTime() - LAST_SEEN_REFRESH_MS);
  await db
    .update(devices)
    .set({ lastSeenAt: input.now })
    .where(
      and(
        eq(devices.deviceId, input.deviceId),
        or(isNull(devices.lastSeenAt), lt(devices.lastSeenAt, cutoff)),
      ),
    );
}

/** 生命周期读模型（含自救码材料，仅供服务端判定，不外泄） */
export interface DeviceLifecycleRecord {
  /** 设备标识 */
  deviceId: string;
  /** 归属账号 */
  accountId: string | null;
  /** `master` / `member` */
  role: string;
  /** 台账状态 */
  status: DeviceStatus;
  /** 自救码哈希（sha256 hex；无码为 null） */
  resumeCodeHash: string | null;
  /** 自救码过期时间 */
  resumeCodeExpiresAt: Date | null;
  /** 登记公钥（SPKI base64；未登记为 null） */
  publicKeySpki: string | null;
  /** 是否占额度 */
  slotHeld: boolean;
}

/** 状态迁移入参 */
export interface DeviceTransitionInput {
  /** 目标设备 */
  deviceId: string;
  /** 允许的前置状态（CAS 比较集） */
  from: DeviceStatus[];
  /** 迁移后的状态 */
  to: DeviceStatus;
  /** 是否释放额度（仅 `remove`/`leave` 为 true） */
  releaseSlot: boolean;
  /** 服务端当前时间 */
  now: Date;
  /** 复用外部事务（幂等键表与业务写同事务） */
  client?: DbClient;
}

/**
 * 读设备生命周期（含自救码材料）。
 *
 * @param deviceId - 设备标识
 * @param client - 复用外部事务（可省略）
 * @returns 生命周期记录或 null
 */
export async function readDeviceLifecycle(
  deviceId: string,
  client?: DbClient,
): Promise<DeviceLifecycleRecord | null> {
  const rows = await resolveClient(client)
    .select({
      deviceId: devices.deviceId,
      accountId: devices.accountId,
      role: devices.role,
      status: devices.status,
      resumeCodeHash: devices.resumeCodeHash,
      resumeCodeExpiresAt: devices.resumeCodeExpiresAt,
      publicKeySpki: devices.publicKeySpki,
      slotHeld: devices.slotHeld,
    })
    .from(devices)
    .where(eq(devices.deviceId, deviceId))
    .limit(1);
  const row = rows[0];
  if (row === undefined) return null;
  return { ...row, status: toStatus(row.status) };
}

/**
 * 状态迁移（CAS：仅当当前状态在 `from` 集合内才更新）。
 *
 * 并发语义（APP `02_设备与邀请.md:259`）：`suspend`/`resume` 与 `remove` 并发时
 * 先到者胜，后到者因状态不匹配得到 `NOT_FOUND`（对外与「不存在」同响应）。
 *
 * @param input - 迁移参数
 * @throws {@link DeviceDomainError} 前置状态不匹配
 */
export async function transitionDeviceStatus(input: DeviceTransitionInput): Promise<void> {
  const rows = await resolveClient(input.client)
    .update(devices)
    .set({
      status: input.to,
      updatedAt: input.now,
      ...(input.releaseSlot ? { slotHeld: false } : {}),
    })
    .where(and(eq(devices.deviceId, input.deviceId), inArray(devices.status, input.from)))
    .returning({ deviceId: devices.deviceId });

  if (rows.length === 0) {
    throw new DeviceDomainError("NOT_FOUND", "设备不存在或状态已变更");
  }
}

/** 自救码写入入参 */
export interface ResumeCodeWriteInput {
  /** 目标设备 */
  deviceId: string;
  /** 自救码哈希（sha256 hex） */
  hash: string;
  /** 过期时间（24h） */
  expiresAt: Date;
  /** 服务端当前时间 */
  now: Date;
  /** 复用外部事务（可省略） */
  client?: DbClient;
}

/**
 * 写入一次性自救码（`suspend` 时下发）。
 *
 * @param input - 设备、哈希、过期时间
 */
export async function writeResumeCode(input: ResumeCodeWriteInput): Promise<void> {
  await resolveClient(input.client)
    .update(devices)
    .set({
      resumeCodeHash: input.hash,
      resumeCodeExpiresAt: input.expiresAt,
      updatedAt: input.now,
    })
    .where(eq(devices.deviceId, input.deviceId));
}

/**
 * 清除自救码（一次性语义：成功恢复即作废）。
 *
 * @param input - 设备与服务端时间
 */
export async function clearResumeCode(input: {
  deviceId: string;
  now: Date;
  client?: DbClient;
}): Promise<void> {
  await resolveClient(input.client)
    .update(devices)
    .set({ resumeCodeHash: null, resumeCodeExpiresAt: null, updatedAt: input.now })
    .where(eq(devices.deviceId, input.deviceId));
}

/**
 * 关闭设备的 active 关联（`remove` → `removed`，`leave` → `left`）。
 *
 * @param input - 设备、目标关联状态、时间
 */
export async function closeAccountLink(input: {
  deviceId: string;
  to: "left" | "removed";
  now: Date;
  client?: DbClient;
}): Promise<void> {
  await resolveClient(input.client)
    .update(deviceAccountLinks)
    .set({ status: input.to, endedAt: input.now })
    .where(
      and(eq(deviceAccountLinks.deviceId, input.deviceId), eq(deviceAccountLinks.status, "active")),
    );
}
