/**
 * API-60 `GET /api/v1/devices` 的应用层编排。
 *
 * 契约挂载与鉴权在 `procedures.ts`，本文件只做：`limit`/`include` 归一 →
 * 频控 → 账号全量分页或设备单行读取 → MVP 常量拼装。
 *
 * MVP 口径（权益/邀请域未上线，`00_合并口径与基线.md` §3）：`deviceLimit = 3`，
 * 额度五桶固定；`official.quota = null` 表示不限量，`total` 只累加有限额度。
 */
import { ORPCError } from "@orpc/server";

import {
  countConsentedDevices,
  listAccountDevices,
  parseDeviceListCursor,
  readListedDevice,
  type DeviceListRow,
} from "@/data/devices-list";
import type { DevicePrincipal } from "@/server/auth/device-token";

import type { AppAuthContext } from "../rule-data/app-auth";
import { resolveAccountId } from "./account-resolution";
import { DEVICE_ERROR_CODES, deviceErrors, type DeviceListResponse } from "./contracts";
import { parseDeviceListInclude, parseDeviceListLimit } from "./list-query";
import { assertDeviceListRateLimit } from "./list-rate-limit";

/** 清单 query（Zod 已按「原样收下」声明，非法值由本层归一为 EC-55）。 */
export interface DeviceListQuery {
  /** 可重复 include（`pendingJoin`/`invite`/`consent`，未知值忽略） */
  include?: readonly string[] | undefined;
  /** 不透明游标（非法即回退首屏） */
  cursor?: string | undefined;
  /** 1~100 的整数串或数字，默认 50 */
  limit?: string | number | undefined;
}

/** 双通道上下文（`Context` 的编排子集，便于单测直接构造）。 */
export interface DeviceListContext {
  /** 设备令牌通道主体（`dst_` 令牌解析成功时非空） */
  device: DevicePrincipal | null;
  /** 账号通道主体（会话/API key 解析成功时非空） */
  app: AppAuthContext | null;
  /** 响应头容器（直调场景可省略） */
  resHeaders?: Headers | undefined;
}

/** MVP 免费档设备上限（权益域未上线） */
const MVP_DEVICE_LIMIT = 3;

/** MVP 免费档统计额度（权益域未上线；上线后只换值不换形状） */
const MVP_QUOTA_BREAKDOWN: DeviceListResponse["quotaBreakdown"] = {
  blacklist: { used: 0, quota: 5_000 },
  whitelist: { used: 0, quota: 1_000 },
  community: { used: 0, quota: 200 },
  official: { used: 0, quota: null },
  total: { used: 0, quota: 6_200 },
};

/**
 * 领域行 → 对外设备行（不含 IP/地理位置/规则内容/库内主键）。
 *
 * @param row - 设备清单行
 * @returns 契约设备行
 */
function toDeviceItem(row: DeviceListRow): DeviceListResponse["devices"][number] {
  return {
    deviceId: row.deviceId,
    name: row.name,
    role: row.role,
    status: row.status,
    platform: row.platform,
    appVersion: row.appVersion,
    deviceModel: row.deviceModel ?? null,
    deviceType: row.deviceType ?? null,
    lastSeenAt: row.lastSeenAt === null ? null : row.lastSeenAt.toISOString(),
    // 端侧能力上报尚未落库（P2）：显式空数组，避免假能力
    capabilities: [],
    statsConsentState: row.statsConsentState,
    joinedAt: row.joinedAt === null ? null : row.joinedAt.toISOString(),
  };
}

/**
 * 设备令牌通道：仅本机 1 行（忽略 `include` 的邀请类包含项，不报错）。
 *
 * @param principal - 设备主体
 * @param includeConsent - 是否读取统计同意状态
 * @returns 清单响应
 * @throws {@link ORPCError} `EC-29`：令牌账号与设备归属不一致；`EC-30`：设备不存在/已移除
 */
async function listOwnDevice(
  principal: DevicePrincipal,
  includeConsent: boolean,
): Promise<DeviceListResponse> {
  const [row, consentedDeviceCount] = await Promise.all([
    readListedDevice(principal.deviceId, includeConsent),
    countConsentedDevices({ deviceId: principal.deviceId }),
  ]);
  if (row === null) {
    throw new ORPCError(DEVICE_ERROR_CODES.notFound, {
      message: deviceErrors[DEVICE_ERROR_CODES.notFound].message,
    });
  }
  // 令牌快照里的账号与设备当前归属不一致 = 跨账号越权 → EC-29
  if (principal.accountId !== null && row.accountId !== principal.accountId) {
    throw new ORPCError(DEVICE_ERROR_CODES.forbidden, {
      message: deviceErrors[DEVICE_ERROR_CODES.forbidden].message,
      data: { reason: "account_mismatch" },
    });
  }

  return {
    devices: [toDeviceItem(row)],
    // MVP 邀请域未上线 + 子设备恒不返回邀请信息（APP §1.3）
    pendingJoin: [],
    invite: null,
    deviceLimit: MVP_DEVICE_LIMIT,
    consentedDeviceCount,
    quotaBreakdown: MVP_QUOTA_BREAKDOWN,
    // 子设备只有 1 行，游标无意义
    nextCursor: null,
  };
}

/**
 * 账号通道：本账号未移除设备全量（keyset 分页）。
 *
 * @param app - 账号通道主体
 * @param query - 分页与 include 生效项
 * @returns 清单响应
 */
async function listAccountScope(
  app: AppAuthContext,
  query: { limit: number; cursor: string | undefined; includeConsent: boolean },
): Promise<DeviceListResponse> {
  const accountId = resolveAccountId(app);
  // 非法/轮换后的游标 → parseDeviceListCursor 返回 null → 首屏（APP §1.5，不返 410/422）
  const cursor = parseDeviceListCursor(query.cursor);
  const [page, consentedDeviceCount] = await Promise.all([
    listAccountDevices({
      accountId,
      limit: query.limit,
      includeConsent: query.includeConsent,
      ...(cursor === null ? {} : { cursor }),
    }),
    countConsentedDevices({ accountId }),
  ]);

  return {
    devices: page.items.map(toDeviceItem),
    // MVP：邀请域未上线，形状先冻结（invite=null / pendingJoin=[]）
    pendingJoin: [],
    invite: null,
    deviceLimit: MVP_DEVICE_LIMIT,
    consentedDeviceCount,
    quotaBreakdown: MVP_QUOTA_BREAKDOWN,
    nextCursor: page.nextCursor,
  };
}

/**
 * 清单端点编排（双通道由中间件先行分派）。
 *
 * @param context - 双通道上下文
 * @param query - 原始 query
 * @returns 清单响应
 * @throws {@link ORPCError} `EC-55` limit 非法；`EC-03` 游客；`EC-29`/`EC-30` 设备通道异常
 */
export async function handleDeviceList(
  context: DeviceListContext,
  query: DeviceListQuery,
): Promise<DeviceListResponse> {
  // limit 校验先于一切 IO：非整数/越界 → 422 EC-55（Zod 层会降级成 400）
  const limit = parseDeviceListLimit(query.limit);
  const include = parseDeviceListInclude(query.include);
  // APP §1.7：显式 no-store，不依赖挂载点默认值
  context.resHeaders?.set("cache-control", "no-store");

  if (context.device !== null) {
    assertDeviceListRateLimit(`dev:${context.device.deviceId}`, Date.now(), context.resHeaders);

    return listOwnDevice(context.device, include.consent);
  }
  if (context.app === null) {
    throw new ORPCError(DEVICE_ERROR_CODES.notAuthenticated, {
      message: deviceErrors[DEVICE_ERROR_CODES.notAuthenticated].message,
    });
  }
  // 账号维度分桶：userId 与本地 account 一一对应（A-22 映射后不漂移）
  assertDeviceListRateLimit(`acc:${context.app.userId}`, Date.now(), context.resHeaders);

  return listAccountScope(context.app, {
    limit,
    cursor: query.cursor,
    includeConsent: include.consent,
  });
}
