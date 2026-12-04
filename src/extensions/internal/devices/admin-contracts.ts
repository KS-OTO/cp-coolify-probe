/**
 * Admin 端设备处置 oRPC Contract（A13/A15 共用写链路）。
 *
 * 归属设备域：`unbind` 解绑成员设备、`forceLogout` 强制下线。
 * 两者都是破坏性操作，契约层强制 `confirmName`（精确匹配设备名）与
 * `reason`（≤200 字，入审计）。
 *
 * REST 映射 `/api/rpc/devicesAdmin/*`，spec 走管理面受保护通道。
 */
import { oc } from "@orpc/contract";

// side-effect 原型扩展：oc.route
import "@orpc/openapi/extensions/route";

import { z } from "zod";

import { protectedSpec } from "@/server/contracts/security";
import { commonErrors } from "@/server/schemas/common";

/** 域标签（管理面 OpenAPI） */
const DEVICES_TAG = "devices";

/** 解绑设备输入 */
export const unbindDeviceInputSchema = z
  .object({
    accountId: z.string().min(1).max(64).describe("设备当前所属账号 ID"),
    deviceId: z
      .string()
      .min(1)
      .max(64)
      .meta({ examples: ["dev_demo02"] })
      .describe("设备 ID"),
    confirmName: z
      .string()
      .min(1)
      .max(64)
      .meta({ examples: ["Bob 的 Windows"] })
      .describe("二次确认：精确输入设备名"),
    reason: z.string().max(200).optional().describe("处置原因（≤200 字，写入审计）"),
  })
  .describe("解绑设备");

/** 解绑设备输出 */
export const unbindDeviceOutputSchema = z
  .object({
    deviceId: z.string().describe("设备 ID"),
    unbound: z.boolean().describe("是否确有有效关联被解除（false 表示已解绑）"),
  })
  .describe("解绑结果");

/** 强制下线输入 */
export const forceLogoutDeviceInputSchema = z
  .object({
    accountId: z.string().min(1).max(64).describe("设备当前所属账号 ID"),
    deviceId: z.string().min(1).max(64).describe("设备 ID"),
    reason: z.string().max(200).optional().describe("处置原因（≤200 字，写入审计）"),
  })
  .describe("强制下线设备");

/** 强制下线输出 */
export const forceLogoutDeviceOutputSchema = z
  .object({
    deviceId: z.string().describe("设备 ID"),
    revokedSessions: z.number().int().min(0).describe("被吊销的会话数"),
  })
  .describe("强制下线结果");

/**
 * 设备处置契约（`devicesAdmin`）。
 */
export const devicesAdminContract = {
  unbind: oc
    .route({
      method: "POST",
      path: "/devices/{deviceId}/unbind",
      summary: "解绑账号下的成员设备",
      description:
        "解除设备与账号的关联并释放设备槽位；仅允许 member 设备，主设备须先在 APP 端转移主控。" +
        "`confirmName` 必须与设备名完全一致。" +
        "权限：internal:devices:manage。破坏性操作，写入审计。",
      successDescription: "返回解绑结果；设备不属于该账号或为主设备为 VALIDATION_ERROR",
      tags: [DEVICES_TAG],
      spec: protectedSpec,
    })
    .input(unbindDeviceInputSchema)
    .output(unbindDeviceOutputSchema)
    .errors(commonErrors),
  forceLogout: oc
    .route({
      method: "POST",
      path: "/devices/{deviceId}/force-logout",
      summary: "强制下线设备",
      description:
        "吊销设备全部会话并清除自救码；设备需用户在 APP 端重新登录。" +
        "权限：internal:devices:manage。破坏性操作，写入审计。",
      successDescription: "返回被吊销的会话数",
      tags: [DEVICES_TAG],
      spec: protectedSpec,
    })
    .input(forceLogoutDeviceInputSchema)
    .output(forceLogoutDeviceOutputSchema)
    .errors(commonErrors),
} as const;
