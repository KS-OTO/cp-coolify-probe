/**
 * Admin 端设备处置 oRPC 实现（A13 设备 tab 的解绑 / 强制下线）。
 *
 * 校验顺序（失败即短路，不做写入）：设备存在 → 属于入参 `accountId` →
 * `unbind` 额外要求 member + `confirmName` 精确匹配设备名 → 写入结果必须真的
 * 释放了归属（否则 `CONFLICT`，避免「点了确认但什么都没发生」）。
 *
 * 审计：成功写 `status=success`，被拒写 `status=error` + `metadata.outcome=denied`；
 * 拒绝也留痕，便于追责与复盘（设计稿 §0 交互纪律）。
 */
import { implement, ORPCError } from "@orpc/server";

import { readDevice } from "@/data/devices";
import { forceLogoutAdminDevice, unbindAdminDevice } from "@/data/devices-admin";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { authMiddleware, requirePermission } from "@/server/middlewares";

import { devicesAdminContract } from "./admin-contracts";

/** 设备域内部权限点。 */
export const DEVICES_ADMIN_PERMS = {
  manage: "internal:devices:manage",
} as const;

/** 写动作标识（与审计词表 `<resource>.<action>` 一致）。 */
type DeviceAction = "device.unbind" | "device.force-logout";

const impl = implement(attachPermissionMeta(devicesAdminContract)).$context<Context>();
const proc = impl.use(authMiddleware);

/**
 * 记录一次被拒的写动作。
 *
 * @param args - 动作、设备、账号、拒绝原因与请求上下文
 */
async function auditDenied(args: {
  action: DeviceAction;
  deviceId: string;
  accountId: string;
  reason: string;
  context: Context;
}): Promise<void> {
  await writeOperationAudit({
    action: args.action,
    resource: "device",
    targetId: args.deviceId,
    summary: `管理员操作被拒（${args.reason}）：设备 ${args.deviceId}`,
    actorRole: "admin",
    status: "error",
    userId: args.context.user?.id,
    userName: args.context.user?.name,
    ip: args.context.ip,
    requestId: args.context.requestId,
    metadata: { accountId: args.accountId, outcome: "denied", reason: args.reason },
  });
}

/**
 * 读取设备并校验归属；失败先留痕再抛错。
 *
 * @param args - 动作、设备与账号、请求上下文
 * @returns 设备记录
 * @throws ORPCError `NOT_FOUND`（设备不存在）或 `VALIDATION_ERROR`（归属不符）
 */
async function loadOwnedDevice(args: {
  action: DeviceAction;
  deviceId: string;
  accountId: string;
  context: Context;
}) {
  const audit = {
    action: args.action,
    deviceId: args.deviceId,
    accountId: args.accountId,
    context: args.context,
  };
  const device = await readDevice(args.deviceId);
  if (device === null) {
    await auditDenied({ ...audit, reason: "device_not_found" });
    throw new ORPCError("NOT_FOUND", { message: "设备不存在" });
  }
  if (device.accountId !== args.accountId) {
    await auditDenied({ ...audit, reason: "not_owned" });
    throw new ORPCError("VALIDATION_ERROR", {
      message: "设备不属于该账号",
      data: { field: "deviceId", reason: "not_owned" },
    });
  }
  return device;
}

/**
 * 设备处置契约实现。
 */
export const devicesAdminRouter = impl.router({
  unbind: proc.unbind
    .use(requirePermission(DEVICES_ADMIN_PERMS.manage))
    .handler(async ({ input, context }) => {
      const device = await loadOwnedDevice({ ...input, action: "device.unbind", context });
      const audit = {
        action: "device.unbind" as const,
        deviceId: input.deviceId,
        accountId: input.accountId,
        context,
      };

      if (device.role !== "member") {
        await auditDenied({ ...audit, reason: "master_device" });
        throw new ORPCError("VALIDATION_ERROR", {
          message: "主设备不能解绑，请先在 APP 端转移主控",
          data: { field: "deviceId", reason: "master_device" },
        });
      }
      if (device.name !== input.confirmName) {
        await auditDenied({ ...audit, reason: "confirm_name_mismatch" });
        throw new ORPCError("VALIDATION_ERROR", {
          message: "设备名与确认输入不一致",
          data: { field: "confirmName", reason: "mismatch" },
        });
      }

      const result = await unbindAdminDevice({
        accountId: input.accountId,
        deviceId: input.deviceId,
        now: new Date(),
      });

      if (!result.unbound) {
        await auditDenied({ ...audit, reason: "no_active_link" });
        throw new ORPCError("CONFLICT", {
          message: "设备当前未绑定该账号，可能已被移除",
          data: { field: "deviceId", reason: "no_active_link" },
        });
      }

      await writeOperationAudit({
        action: "device.unbind",
        resource: "device",
        targetId: input.deviceId,
        summary:
          input.reason === undefined
            ? `管理员解绑设备「${device.name}」（账号 ${input.accountId}）`
            : `管理员解绑设备「${device.name}」（账号 ${input.accountId}）：${input.reason}`,
        actorRole: "admin",
        userId: context.user?.id,
        userName: context.user?.name,
        ip: context.ip,
        requestId: context.requestId,
        metadata: {
          accountId: input.accountId,
          unbound: result.unbound,
          reason: input.reason ?? null,
        },
      });

      return { deviceId: input.deviceId, unbound: result.unbound };
    }),

  forceLogout: proc.forceLogout
    .use(requirePermission(DEVICES_ADMIN_PERMS.manage))
    .handler(async ({ input, context }) => {
      const device = await loadOwnedDevice({ ...input, action: "device.force-logout", context });

      const result = await forceLogoutAdminDevice({ deviceId: device.deviceId, now: new Date() });

      await writeOperationAudit({
        action: "device.force-logout",
        resource: "device",
        targetId: input.deviceId,
        summary:
          input.reason === undefined
            ? `管理员强制下线设备「${device.name}」`
            : `管理员强制下线设备「${device.name}」：${input.reason}`,
        actorRole: "admin",
        userId: context.user?.id,
        userName: context.user?.name,
        ip: context.ip,
        requestId: context.requestId,
        metadata: {
          accountId: input.accountId,
          revokedSessions: result.revokedSessions,
          reason: input.reason ?? null,
        },
      });

      return { deviceId: input.deviceId, revokedSessions: result.revokedSessions };
    }),
});
