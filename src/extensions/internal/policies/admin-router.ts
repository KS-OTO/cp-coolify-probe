import { implement, ORPCError } from "@orpc/server";

import {
  deactivateAdminPolicy,
  getAdminNetworkPolicy,
  getAdminPolicy,
  listAdminPolicyEntries,
  listAdminPolicyReceipts,
  parseAdminEntryCursor,
} from "@/data/policies-admin";
/**
 * Admin 端防护配置 oRPC 实现（A14）。
 *
 * 读：详情 / 条目分页 / 网络策略 / 应用回执；写：仅 `deactivate`（归档）。
 * 归档前校验名称精确匹配；已归档或不存在时按语义分别返回 `CONFLICT` / `NOT_FOUND`。
 */
import { asEnum } from "@/db/rows";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { authMiddleware, requirePermission } from "@/server/middlewares";

import { policiesAdminContract } from "./admin-contracts";

/** 策略域内部权限点。 */
export const POLICIES_ADMIN_PERMS = {
  view: "internal:policies:view",
  manage: "internal:policies:manage",
  receipts: "internal:devices:view",
} as const;

const impl = implement(attachPermissionMeta(policiesAdminContract)).$context<Context>();
const proc = impl.use(authMiddleware);

/**
 * 时间戳 → ISO 字符串（数据层已归一，此处兜 `Date` 与字符串两种形态）。
 *
 * @param value - 日期、ISO/PG 文本或 null
 * @returns ISO 字符串或 null
 */
function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

/**
 * 读取策略集并断言存在。
 *
 * @param policyId - 策略集 ID
 * @returns 详情
 * @throws ORPCError `NOT_FOUND`
 */
async function requirePolicy(policyId: string) {
  const detail = await getAdminPolicy(policyId);
  if (detail === null) {
    throw new ORPCError("NOT_FOUND", { message: "防护配置不存在" });
  }
  return detail;
}

/**
 * 防护配置契约实现。
 */
export const policiesAdminRouter = impl.router({
  get: proc.get.use(requirePermission(POLICIES_ADMIN_PERMS.view)).handler(async ({ input }) => {
    const detail = await requirePolicy(input.policyId);

    return {
      policyId: detail.policyId,
      accountId: detail.accountId,
      accountDisplayName: detail.accountDisplayName,
      accountEmailMasked: detail.accountEmailMasked,
      name: detail.name,
      status: asEnum(detail.status, ["active", "archived"] as const, "active"),
      policyRevision: detail.policyRevision,
      entriesRevision: detail.entriesRevision,
      networkPolicyRevision: detail.networkPolicyRevision,
      mergeSpecVersion: detail.mergeSpecVersion,
      createdAt: iso(detail.createdAt) ?? "",
      updatedAt: iso(detail.updatedAt) ?? "",
      kindCounts: {
        activeEntries: detail.activeEntryCount,
        deletedEntries: detail.deletedEntryCount,
        blacklist: detail.blacklistCount,
        whitelist: detail.whitelistCount,
        fromSource: detail.sourceEntryCount,
      },
      devices: {
        count: detail.deviceCount,
        samples: detail.devices.map((device) => ({
          deviceId: device.deviceId,
          name: device.name,
          role: asEnum(device.role, ["master", "member"] as const, "member"),
          status: device.status,
          lastSeenAt: iso(device.lastSeenAt),
        })),
      },
    };
  }),

  listEntries: proc.listEntries
    .use(requirePermission(POLICIES_ADMIN_PERMS.view))
    .handler(async ({ input }) => {
      const cursor = input.cursor === undefined ? undefined : parseAdminEntryCursor(input.cursor);
      if (input.cursor !== undefined && cursor === null) {
        throw new ORPCError("VALIDATION_ERROR", {
          message: "游标无效或已过期，请从第一页重新开始",
          data: { field: "cursor", reason: "malformed" },
        });
      }

      const page = await listAdminPolicyEntries({
        policyId: input.policyId,
        kind: input.kind,
        q: input.q,
        entryType: input.entryType,
        origin: input.origin,
        enabled: input.enabled,
        includeDeleted: input.includeDeleted,
        cursor: cursor ?? undefined,
        limit: input.limit,
      });

      return {
        items: page.items.map((row) => ({
          ...row,
          kind: asEnum(row.kind, ["blacklist", "whitelist"] as const, "blacklist"),
          entryType: asEnum(
            row.entryType,
            ["domain", "wildcard", "regex", "adblock"] as const,
            "domain",
          ),
          origin: asEnum(row.origin, ["user", "source"] as const, "user"),
          deletedAt: iso(row.deletedAt),
          updatedAt: iso(row.updatedAt) ?? "",
        })),
        nextCursor: page.nextCursor,
      };
    }),

  getNetwork: proc.getNetwork
    .use(requirePermission(POLICIES_ADMIN_PERMS.view))
    .handler(async ({ input }) => {
      await requirePolicy(input.policyId);
      const networkPolicy = await getAdminNetworkPolicy(input.policyId);

      if (networkPolicy === null) return { networkPolicy: null };

      return { networkPolicy: { ...networkPolicy, updatedAt: iso(networkPolicy.updatedAt) } };
    }),

  listReceipts: proc.listReceipts
    .use(requirePermission(POLICIES_ADMIN_PERMS.receipts))
    .handler(async ({ input }) => {
      const items = await listAdminPolicyReceipts({ policyId: input.policyId, limit: input.limit });

      return {
        items: items.map((row) => ({
          ...row,
          result: asEnum(
            row.result,
            ["applied", "rejected", "failed", "rolled_back"] as const,
            "failed",
          ),
          appliedAt: iso(row.appliedAt) ?? "",
        })),
      };
    }),

  deactivate: proc.deactivate
    .use(requirePermission(POLICIES_ADMIN_PERMS.manage))
    .handler(async ({ input, context }) => {
      const detail = await requirePolicy(input.policyId);
      if (detail.status !== "active") {
        throw new ORPCError("CONFLICT", {
          message: "该防护配置已停用",
          data: { field: "policyId", reason: "already_archived" },
        });
      }
      if (detail.name !== input.confirmName) {
        throw new ORPCError("VALIDATION_ERROR", {
          message: "配置名称与确认输入不一致",
          data: { field: "confirmName", reason: "mismatch" },
        });
      }

      const result = await deactivateAdminPolicy({ policyId: input.policyId, now: new Date() });
      if (!result.archived) {
        throw new ORPCError("CONFLICT", {
          message: "该防护配置已停用",
          data: { field: "policyId", reason: "already_archived" },
        });
      }

      const updatedAt = new Date();
      await writeOperationAudit({
        action: "policy.deactivate",
        resource: "policy",
        targetId: input.policyId,
        summary:
          input.reason === undefined
            ? `管理员停用防护配置「${detail.name}」（账号 ${detail.accountId}）`
            : `管理员停用防护配置「${detail.name}」（账号 ${detail.accountId}）：${input.reason}`,
        actorRole: "admin",
        userId: context.user?.id,
        userName: context.user?.name,
        ip: context.ip,
        requestId: context.requestId,
        metadata: { accountId: detail.accountId, reason: input.reason ?? null },
      });

      return {
        policyId: input.policyId,
        status: "archived" as const,
        updatedAt: updatedAt.toISOString(),
      };
    }),
});
