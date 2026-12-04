/**
 * 设备动作错误构造器（从 `device-actions.ts` 拆出，单文件 ≤500 行门）。
 *
 * 全部错误码取自冻结目录 `DEVICE_ERROR_CODES`，文案取 `deviceErrors`——
 * 禁止在此自造码或自写文案（`scripts/contract/check-orpc-codes.ts` 会拦）。
 */
import { ORPCError } from "@orpc/server";

import { DEVICE_ERROR_CODES, deviceErrors } from "./contracts";

/**
 * 构造 422 字段错误。
 *
 * @param field - 失败字段
 * @returns oRPC 错误
 */
export function invalidField(field: string): ORPCError<string, { field: string }> {
  return new ORPCError(DEVICE_ERROR_CODES.invalid, {
    message: deviceErrors[DEVICE_ERROR_CODES.invalid].message,
    data: { field },
  });
}

/**
 * 构造 `410 EC-903`（自救码曾有效但已过期，`#64` 一码一状态）。
 *
 * @returns oRPC 错误
 */
export function resumeCodeExpired(): ORPCError<string, { field: string; reason: string }> {
  return new ORPCError(DEVICE_ERROR_CODES.resumeCodeExpired, {
    message: deviceErrors[DEVICE_ERROR_CODES.resumeCodeExpired].message,
    data: { field: "resumeCode", reason: "resume_code_expired" },
  });
}

/**
 * 构造 404（不存在与越权同响应）。
 *
 * @returns oRPC 错误
 */
export function notFound(): ORPCError<string, undefined> {
  return new ORPCError(DEVICE_ERROR_CODES.notFound, {
    message: deviceErrors[DEVICE_ERROR_CODES.notFound].message,
  });
}

/**
 * 构造 403（角色不匹配）。
 *
 * @returns oRPC 错误
 */
export function forbidden(): ORPCError<string, undefined> {
  return new ORPCError(DEVICE_ERROR_CODES.forbidden, {
    message: deviceErrors[DEVICE_ERROR_CODES.forbidden].message,
  });
}
