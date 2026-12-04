/**
 * 统计查询/删桶的调用方解析与设备集合裁决（API-73 / API-74）。
 *
 * @remarks 双通道：`dst_…` → 设备通道；其余 → 账号通道（better-auth JWT 直验）。
 * 裁决顺序固定：通道合法性 → 视角合法性 → 目标设备归属 → 同意状态 → 匿名门槛。
 * 越权与不存在同响应（403 `EC-29`），不泄露设备或方案是否存在。
 */
import { ORPCError } from "@orpc/server";

import { listConsentedDeviceIds, readStatsConsent } from "@/data/consent";
import { readDevice, type DeviceRecord } from "@/data/devices";
import { readPolicy } from "@/data/policies";
import { purgeOwnerKey } from "@/data/stats-purge";

import type { AppAuthContext } from "../rule-data/app-auth";
import { STATS_ERROR_CODES } from "./contracts";

/** 调用方（恰好一路非空） */
export interface StatsCaller {
  /** 账号主体（账号令牌通道） */
  app: AppAuthContext | null;
  /** 设备主体（设备令牌通道） */
  device: { deviceId: string; accountId: string | null } | null;
}

/** 查询/删除视角 */
export type StatsScope = "device" | "policy" | "account";

/**
 * 403 `EC-29`。
 *
 * @param message - 对外文案
 * @returns oRPC 错误
 */
export function forbidden(message: string): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.forbidden, { message, data: {} });
}

/**
 * 401 `EC-04`。
 *
 * @param message - 对外文案
 * @returns oRPC 错误
 */
export function unauthorized(message: string): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.unauthorized, { message, data: {} });
}

/**
 * 403 `EC-67`（同意/匿名门槛）。
 *
 * @param data - 只允许计数字段（禁域名、IP、设备标识）
 * @returns oRPC 错误
 */
export function consentRequired(data: {
  consentedDeviceCount: number;
  reason: "not_consented" | "epoch_stale" | "k_below_threshold";
  domainKAnonymity?: number;
}): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.consentRequired, {
    message: "统计同意未满足或样本不足",
    data: { ...data },
  });
}

/**
 * 409 `EC-78`（删除进行中）。
 *
 * @param purgeEta - 预计完成时刻
 * @returns oRPC 错误
 */
export function purgeInProgress(purgeEta: string): ORPCError<string, object> {
  return new ORPCError(STATS_ERROR_CODES.purgeInProgress, {
    message: "统计删除进行中",
    data: { purgeEta },
  });
}

/**
 * 解析调用方账号。
 *
 * @param caller - 调用方
 * @returns 账号标识；匿名设备返回 null
 */
export async function callerAccountId(caller: StatsCaller): Promise<string | null> {
  if (caller.app !== null) {
    return caller.app.userId;
  }
  return caller.device?.accountId ?? null;
}

/**
 * 账号通道是否为主控（设备绑定登录时校验 `role=master`）。
 *
 * @param caller - 调用方
 * @returns 是否主控
 */
export async function isMasterCaller(caller: StatsCaller): Promise<boolean> {
  if (caller.app === null) return false;
  if (caller.app.deviceId === null) return true;
  const device = await readDevice(caller.app.deviceId);
  return device?.status === "active" && device.role === "master";
}

/**
 * 读取设备并校验归属。
 *
 * @param deviceId - 目标设备
 * @param accountId - 调用方账号（null 表示匿名设备本人）
 * @returns 设备行
 */
async function ownedDevice(deviceId: string, accountId: string | null): Promise<DeviceRecord> {
  const device = await readDevice(deviceId);
  if (device === null) throw forbidden("无权限或设备不存在");
  const owner = device.accountId ?? null;
  if (owner !== accountId) throw forbidden("无权限或设备不存在");
  if (device.status === "removed") throw forbidden("无权限或设备不存在");
  return device;
}

/**
 * 方案归属校验（MVP 单活集：方案属于账号即覆盖其全部已同意设备）。
 *
 * @param policyId - 方案标识
 * @param accountId - 调用方账号
 * @returns 方案标识
 */
async function ownedPolicy(policyId: string, accountId: string | null): Promise<string> {
  if (accountId === null) throw forbidden("无权限或方案不存在");
  const policy = await readPolicy(policyId);
  if (policy === null || policy.accountId !== accountId) throw forbidden("无权限或方案不存在");
  return policy.policyId;
}

/**
 * 设备视角的目标设备集合。
 *
 * @param caller - 调用方
 * @param accountId - 调用方账号
 * @param requested - 请求显式指定的设备（可空）
 * @returns 目标设备标识
 */
async function deviceScopeTarget(
  caller: StatsCaller,
  accountId: string | null,
  requested: string | undefined,
): Promise<string> {
  if (requested === undefined || requested === "") {
    const own = caller.device?.deviceId ?? caller.app?.deviceId ?? null;
    if (own === null) throw forbidden("设备视角需要 deviceId");
    return own;
  }
  return (await ownedDevice(requested, accountId)).deviceId;
}

/** 已验证的查询范围 */
export interface ResolvedScope {
  /** 视角 */
  scope: StatsScope;
  /** 账号标识 */
  accountId: string | null;
  /** 目标设备集合（已同意） */
  deviceIds: string[];
  /** 视角内设备数（`deviceCount`） */
  deviceCount: number;
  /** 已同意设备数（k 分母） */
  consentedDeviceCount: number;
  /** 强制抑制明细的原因（防护方案级 / 未采集） */
  suppressed: "policyScope" | null;
  /** 幂等/删除任务归属键 */
  ownerKey: string;
}

/**
 * 设备视角范围。
 *
 * @param caller - 调用方
 * @param accountId - 调用方账号
 * @param requested - 请求指定的设备
 * @returns 已验证范围
 */
async function deviceScope(
  caller: StatsCaller,
  accountId: string | null,
  requested: string | undefined,
): Promise<ResolvedScope> {
  const target = await deviceScopeTarget(caller, accountId, requested);
  const consent = await readStatsConsent(target);
  if (consent?.state !== "granted") {
    throw consentRequired({ consentedDeviceCount: 0, reason: "not_consented" });
  }
  return {
    scope: "device",
    accountId,
    deviceIds: [target],
    deviceCount: 1,
    consentedDeviceCount: 1,
    suppressed: null,
    ownerKey: purgeOwnerKey(accountId, target),
  };
}

/**
 * 账号内已同意设备。
 *
 * @param accountId - 账号标识
 * @returns 设备集合
 */
async function consentedDevices(accountId: string | null): Promise<string[]> {
  return accountId === null ? [] : listConsentedDeviceIds(accountId);
}

/**
 * 防护方案视角范围。
 *
 * @param accountId - 调用方账号
 * @param policyId - 方案标识
 * @returns 已验证范围
 */
async function policyScope(
  accountId: string | null,
  policyId: string | undefined,
): Promise<ResolvedScope> {
  if (policyId === undefined || policyId === "") {
    throw new ORPCError(STATS_ERROR_CODES.malformed, {
      message: "缺少必填字段 policyId",
      data: { fields: ["policyId"] },
    });
  }
  await ownedPolicy(policyId, accountId);
  const consented = await consentedDevices(accountId);
  return {
    scope: "policy",
    accountId,
    deviceIds: consented,
    deviceCount: consented.length,
    consentedDeviceCount: consented.length,
    suppressed: "policyScope",
    ownerKey: purgeOwnerKey(accountId, null),
  };
}

/**
 * 账号视角范围。
 *
 * @param accountId - 调用方账号
 * @returns 已验证范围
 */
async function accountScope(accountId: string | null): Promise<ResolvedScope> {
  const consented = await consentedDevices(accountId);
  return {
    scope: "account",
    accountId,
    deviceIds: consented,
    deviceCount: consented.length,
    consentedDeviceCount: consented.length,
    suppressed: null,
    ownerKey: purgeOwnerKey(accountId, null),
  };
}

/**
 * 解析视角与设备集合。
 *
 * @param caller - 调用方
 * @param input - 请求参数
 * @returns 已验证范围
 */
export async function resolveQueryScope(
  caller: StatsCaller,
  input: { scope: StatsScope; deviceId?: string | undefined; policyId?: string | undefined },
): Promise<ResolvedScope> {
  if (input.scope === "account" && caller.device !== null) {
    throw forbidden("设备令牌不可查询账号视角");
  }
  const accountId = await callerAccountId(caller);
  if (input.scope === "device") {
    return deviceScope(caller, accountId, input.deviceId);
  }
  if (input.scope === "policy") return policyScope(accountId, input.policyId);
  return accountScope(accountId);
}
