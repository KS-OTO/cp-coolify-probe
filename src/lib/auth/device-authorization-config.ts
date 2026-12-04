/**
 * 官方 deviceAuthorization 插件选项（服务端 `plugins.ts` 唯一来源）。
 *
 * 与 UI 层（`src/lib/auth/device-authorization-plugin.ts`）的 `userCodeLength`
 * **必须一致**：服务端生成 8 位短码，输入框只渲染 8 格；两侧漂移会让用户永远
 * 输不满 / 输多，从而无法认领。
 *
 * @remarks
 * - `expiresIn` / `interval` 使用 better-auth 的 `ms` 字符串格式；
 * - `verificationUri` 必须是站内审批页（绝对地址），否则设备端展示的
 *   `verification_uri` 会回退到相对路径 `/device`，用户无法定位审批入口；
 * - 审批页带 locale 前缀（intlayer 默认语言），`verification_uri_complete`
 *   由插件自动附加 `?user_code=`。
 */
import type { DeviceAuthorizationOptions } from "better-auth/plugins/device-authorization";

import { DEFAULT_LOCALE } from "@/lib/i18n/locales";

/** 设备码有效期（官方格式） */
export const DEVICE_AUTHORIZATION_EXPIRES_IN = "30m";

/** 设备轮询最小间隔（官方格式；对应 `pollingInterval=5000ms`） */
export const DEVICE_AUTHORIZATION_INTERVAL = "5s";

/** 用户短码长度（服务端生成与 UI 输入框共用） */
export const DEVICE_AUTHORIZATION_USER_CODE_LENGTH = 8;

/** 站内审批页路由段（`/[locale]/auth/device`） */
export const DEVICE_AUTHORIZATION_PATH = "device";

/** 本模块产出的插件选项子集 */
export type DeviceAuthorizationPluginOptions = Pick<
  DeviceAuthorizationOptions,
  "expiresIn" | "interval" | "userCodeLength" | "verificationUri"
>;

/**
 * 构建设备授权插件选项。
 *
 * @param url - 站点基址（如 `https://app.example.com`，允许尾部斜杠）
 * @returns 官方 `deviceAuthorization()` 可直接消费的选项
 */
export function buildDeviceAuthorizationOptions(url: string): DeviceAuthorizationPluginOptions {
  const baseUrl = url.replace(/\/+$/, "");
  return {
    expiresIn: DEVICE_AUTHORIZATION_EXPIRES_IN,
    interval: DEVICE_AUTHORIZATION_INTERVAL,
    userCodeLength: DEVICE_AUTHORIZATION_USER_CODE_LENGTH,
    verificationUri: `${baseUrl}/${DEFAULT_LOCALE}/auth/${DEVICE_AUTHORIZATION_PATH}`,
  };
}
