/**
 * Admin 端 APP 账号 oRPC 实现（A12 列表 / A13 详情与三个 tab）。
 *
 * contract-first：契约见 ./admin-contracts，本文件只实现。RPC 通道
 * `/api/rpc/appAccountsAdmin/*`，Admin UI 经 `src/lib/api/client.ts` 消费。
 *
 * 鉴权：模板 `authMiddleware` + `internal:*` 权限点（`src/lib/auth/permission-catalog.ts`
 * 的 `API_KEY_SCOPES` 登记；当前仅 `role=admin` 通过）。
 * 只读：本域无写操作，设备处置在同一 accountId 下由 `devicesAdmin` 提供。
 */
import { implement, ORPCError } from "@orpc/server";

import { getAdminAppAccount } from "@/data/app-account-detail";
import { getAdminAccountActivity, listAdminAccountConsents } from "@/data/app-account-relations";
import {
  listAdminAccountRuleFiles,
  parseAdminAccountRuleFileCursor,
} from "@/data/app-account-rule-files";
import { listAdminAppAccounts, parseAdminAccountCursor } from "@/data/app-accounts-admin";
import {
  listAdminAccountDevices,
  parseAdminDeviceCursor,
  type AdminDeviceRow,
} from "@/data/devices-admin";
import { asEnum } from "@/db/rows";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { authMiddleware, requirePermission } from "@/server/middlewares";

import { appAccountsAdminContract } from "./admin-contracts";

/** 内部权限点（`internal:` 命名空间；模板 `can()` 对未注册点 fail-closed）。 */
export const APP_ACCOUNTS_ADMIN_PERMS = {
  view: "internal:app-accounts:view",
  detail: "internal:app-accounts:detail",
  devices: "internal:devices:view",
  stats: "internal:stats:view",
  feedback: "internal:feedback:view",
} as const;

/** 路由构建基座（无中间件——router 构建不得重复注入）。 */
const impl = implement(attachPermissionMeta(appAccountsAdminContract)).$context<Context>();
/** 叶子基座：扩展不走模板 `implement().use()` 链，鉴权必须在此注入。 */
const proc = impl.use(authMiddleware);

/**
 * 时间戳 → ISO 字符串（契约一律 `z.iso.datetime()`）。
 *
 * 数据层已归一为 ISO 串，此处兜住 `Date` 与直传字符串两种形态。
 *
 * @param value - 日期、ISO/PG 文本或 null
 * @returns ISO 字符串或 null
 */
function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/** 设备行 → 契约形态（日期转 ISO）。 */
function toDeviceRow(row: AdminDeviceRow) {
  return {
    deviceId: row.deviceId,
    name: row.name,
    platform: row.platform,
    appVersion: row.appVersion,
    deviceModel: row.deviceModel ?? null,
    deviceType: row.deviceType ?? null,
    role: asEnum(row.role, ["master", "member"] as const, "member"),
    status: asEnum(row.status, ["active", "suspended", "removed"] as const, "suspended"),
    lastHeartbeatAt: iso(row.lastHeartbeatAt),
    lastSeenAt: iso(row.lastSeenAt),
    joinedVia:
      row.joinedVia === null
        ? null
        : asEnum(row.joinedVia, ["claim", "invite", "register"] as const, "register"),
    joinedAt: iso(row.joinedAt),
    endedAt: iso(row.endedAt),
    slotHeld: row.slotHeld,
  };
}

/**
 * Admin 端 APP 账号契约实现。
 */
export const appAccountsAdminRouter = impl.router({
  list: proc.list
    .use(requirePermission(APP_ACCOUNTS_ADMIN_PERMS.view))
    .handler(async ({ input }) => {
      const cursor =
        input.cursor === undefined
          ? undefined
          : parseAdminAccountCursor(input.cursor, { sort: input.sort, order: input.order });
      if (input.cursor !== undefined && cursor === null) {
        throw new ORPCError("VALIDATION_ERROR", {
          message: "游标无效或已过期，请从第一页重新开始",
          data: { field: "cursor", reason: "malformed" },
        });
      }
      const page = await listAdminAppAccounts({
        q: input.q,
        consent: input.consent,
        policy: input.policy,
        from: input.from === undefined ? undefined : new Date(input.from),
        to: input.to === undefined ? undefined : new Date(input.to),
        sort: input.sort,
        order: input.order,
        cursor: cursor ?? undefined,
        limit: input.limit,
      });

      return {
        items: page.items.map((row) => ({
          ...row,
          policyStatus:
            row.policyStatus === null
              ? null
              : asEnum(row.policyStatus, ["active", "archived"] as const, "active"),
          lastAuthAt: iso(row.lastAuthAt),
          createdAt: iso(row.createdAt) ?? "",
        })),
        total: page.total,
        totalCapped: page.totalCapped,
        nextCursor: page.nextCursor,
      };
    }),

  get: proc.get
    .use(requirePermission(APP_ACCOUNTS_ADMIN_PERMS.detail))
    .handler(async ({ input }) => {
      const detail = await getAdminAppAccount(input.accountId);
      if (detail === null) {
        throw new ORPCError("NOT_FOUND", { message: "账号不存在或已被删除" });
      }

      return {
        account: {
          ...detail.account,
          lastAuthAt: iso(detail.account.lastAuthAt),
          createdAt: iso(detail.account.createdAt) ?? "",
          updatedAt: iso(detail.account.updatedAt) ?? "",
        },
        devices: detail.devices,
        policy:
          detail.policy === null
            ? null
            : {
                ...detail.policy,
                status: asEnum(detail.policy.status, ["active", "archived"] as const, "active"),
                updatedAt: iso(detail.policy.updatedAt) ?? "",
              },
        consent: detail.consent,
        counts: detail.counts,
        legacyUserId: detail.legacyUserId,
      };
    }),

  listDevices: proc.listDevices
    .use(requirePermission(APP_ACCOUNTS_ADMIN_PERMS.devices))
    .handler(async ({ input }) => {
      const cursor = input.cursor === undefined ? undefined : parseAdminDeviceCursor(input.cursor);
      if (input.cursor !== undefined && cursor === null) {
        throw new ORPCError("VALIDATION_ERROR", {
          message: "游标无效或已过期，请从第一页重新开始",
          data: { field: "cursor", reason: "malformed" },
        });
      }
      const page = await listAdminAccountDevices({
        accountId: input.accountId,
        q: input.q,
        deviceId: input.deviceId,
        platform: input.platform,
        deviceType: input.deviceType,
        status: input.status,
        role: input.role,
        cursor: cursor ?? undefined,
        limit: input.limit,
      });

      return { items: page.items.map(toDeviceRow), nextCursor: page.nextCursor };
    }),

  listLegacyRuleFiles: proc.listLegacyRuleFiles
    .use(requirePermission(APP_ACCOUNTS_ADMIN_PERMS.view))
    .handler(async ({ input }) => {
      const cursor =
        input.cursor === undefined ? undefined : parseAdminAccountRuleFileCursor(input.cursor);
      if (input.cursor !== undefined && cursor === null) {
        throw new ORPCError("VALIDATION_ERROR", {
          message: "游标无效或已过期，请从第一页重新开始",
          data: { field: "cursor", reason: "malformed" },
        });
      }
      const page = await listAdminAccountRuleFiles({
        accountId: input.accountId,
        cursor: cursor ?? undefined,
        limit: input.limit,
      });
      if (page === null) {
        throw new ORPCError("NOT_FOUND", { message: "账号不存在或已被删除" });
      }

      return {
        items: page.items.map((row) => ({
          ...row,
          createdAt: iso(row.createdAt) ?? "",
          updatedAt: iso(row.updatedAt) ?? "",
        })),
        nextCursor: page.nextCursor,
      };
    }),

  listConsents: proc.listConsents
    .use(requirePermission(APP_ACCOUNTS_ADMIN_PERMS.stats))
    .handler(async ({ input }) => {
      const rows = await listAdminAccountConsents({ accountId: input.accountId });

      return {
        items: rows.map((row) => ({
          ...row,
          state: asEnum(row.state, ["granted", "revoked"] as const, "revoked"),
          consentedAt: iso(row.consentedAt),
          revokedAt: iso(row.revokedAt),
          updatedAt: iso(row.updatedAt) ?? "",
        })),
      };
    }),

  recentActivity: proc.recentActivity
    .use(requirePermission(APP_ACCOUNTS_ADMIN_PERMS.feedback))
    .handler(async ({ input }) => {
      const activity = await getAdminAccountActivity({
        accountId: input.accountId,
        feedbackLimit: input.limit,
      });

      return {
        notifications: activity.notifications.map((row) => ({
          ...row,
          createdAt: iso(row.createdAt) ?? "",
        })),
        feedback: activity.feedback.map((row) => ({
          ...row,
          createdAt: iso(row.createdAt) ?? "",
        })),
      };
    }),
});
