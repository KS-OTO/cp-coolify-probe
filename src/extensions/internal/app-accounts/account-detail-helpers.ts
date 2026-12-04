/**
 * A13 详情页的纯函数助手：tab 白名单解析 + oRPC 错误码读取。
 *
 * 独立成模块是为了让 `account-detail-view.tsx` 留在 500 行预算内，
 * 同时这两条 helper 可脱离 React 单独测试。
 */

import type { DetailTab } from "./account-detail-sections";

/** tab 白名单（URL 值 → 键） */
export const TABS: readonly DetailTab[] = ["overview", "policy", "devices", "activity", "legacy"];

/**
 * 解析 `?tab=`，非法值回退概览。
 *
 * @param raw - URL 上的 tab 值
 * @returns 合法 tab 键
 */
export function readTab(raw: string | null): DetailTab {
  return TABS.find((tab) => tab === raw) ?? "overview";
}

/**
 * 从 oRPC 错误对象读取稳定 code。
 *
 * @param error - 捕获值
 * @returns 错误码；无可识别 code 时回落 `INTERNAL_ERROR`
 */
export function readErrorCode(error: unknown): string {
  if (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }

  return "INTERNAL_ERROR";
}
