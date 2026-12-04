/**
 * `GET /api/v1/devices` 查询参数解析（APP `02_设备与邀请.md` §1.5）。
 *
 * 两处有意为之的「不报错」：
 * - `include` 未知值忽略；全部未知或未传 → 按**全含**处理（且含 `consent`）；
 * - `limit` 的边界校验放在这里而不是 Zod：oRPC 输入校验失败固定为 400 `BAD_REQUEST`，
 *   而 APP 契约要求越界/非法 → 422 `EC-55`（`§0.6` 取值非法口径）。
 */
import { ORPCError } from "@orpc/server";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/** 默认每页条数（APP §1.5） */
export const DEVICE_LIST_DEFAULT_LIMIT = 50;
/** 每页条数上限（APP §1.5） */
export const DEVICE_LIST_MAX_LIMIT = 100;

/** 已知的 `include` 取值（可重复） */
const KNOWN_INCLUDE_VALUES = ["pendingJoin", "invite", "consent"] as const;

/** `include` 解析结果 */
export interface DeviceListInclude {
  /** 是否包含待加入条目 */
  pendingJoin: boolean;
  /** 是否包含当前邀请摘要 */
  invite: boolean;
  /** 是否包含统计同意状态 */
  consent: boolean;
}

/**
 * 解析可重复的 `include` 查询参数。
 *
 * @param raw - 原始取值（未传/空数组均视为全含）
 * @returns 生效的包含项；未知值不出现
 */
export function parseDeviceListInclude(raw: readonly string[] | undefined): DeviceListInclude {
  const requested = new Set(raw ?? []);
  const hasKnown = KNOWN_INCLUDE_VALUES.some((value) => requested.has(value));
  if (!hasKnown) return { pendingJoin: true, invite: true, consent: true };

  return {
    pendingJoin: requested.has("pendingJoin"),
    invite: requested.has("invite"),
    consent: requested.has("consent"),
  };
}

/**
 * 解析正整数文本。
 *
 * @param raw - 端侧文本
 * @returns 数值；非纯数字为 null
 */
function parseIntegerText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);

  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * 解析并校验 `limit`（1~100，默认 50）。
 *
 * @param raw - 原始取值（HTTP 查询串为字符串；测试可直接传数字）
 * @returns 生效条数
 * @throws {@link ORPCError} `EC-55`：非整数或越界（`data.field=limit`）
 */
export function parseDeviceListLimit(raw: string | number | undefined): number {
  if (raw === undefined) return DEVICE_LIST_DEFAULT_LIMIT;
  const parsed = typeof raw === "number" ? raw : parseIntegerText(raw);
  if (parsed === null) {
    throw new ORPCError(DEVICE_ERROR_CODES.invalid, {
      message: deviceErrors[DEVICE_ERROR_CODES.invalid].message,
      data: { field: "limit", reason: "not_integer" },
    });
  }
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > DEVICE_LIST_MAX_LIMIT) {
    throw new ORPCError(DEVICE_ERROR_CODES.invalid, {
      message: deviceErrors[DEVICE_ERROR_CODES.invalid].message,
      data: { field: "limit", reason: "out_of_range" },
    });
  }

  return parsed;
}
