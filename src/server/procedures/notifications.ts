/**
 * Notifications oRPC Procedure 实现（契约 §7.2.8）。
 *
 * 消费端（★P1-5）：U/A 端顶部铃铛共用同一组端点；仅本人可见，越权 404 模糊。
 * adminSend 支持 all / role / user 三种目标（notifications.edit）。
 *
 * DAL 采用 handler 内动态 import（沿用 users.ts 范式）：与 middlewares /
 * config 一致的延迟加载，避免 procedure 模块与 DB 链静态耦合（测试友好，
 * 同 src/lib/auth/config.ts 中 loadOAuthProviders 的说明）。
 */
import { implement } from "@orpc/server";

import type { CreateNotificationsInput } from "@/data/notifications";
import type { Context } from "@/server/context";
import { notificationsContract } from "@/server/contracts/notifications";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import {
  auditWriteMiddleware,
  authMiddleware,
  requireAuthMiddleware,
  requirePermission,
} from "@/server/middlewares";

/** 分页参数归一化 */
function normalizePagination(input: { page?: number; pageSize?: number }) {
  return {
    page: input.page ?? 1,
    pageSize: input.pageSize ?? 20,
  };
}

/** Notifications 契约实现基座（注入 context + 认证中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(notificationsContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/** 单批插入上限：收件人超过该值时拆多批，避免单事务/单语句过大 */
const SEND_BATCH_SIZE = 500;

/** adminSend 受众解析入参（契约输入子集） */
interface SendTargetInput {
  /** 目标类型：全部用户 / 指定角色 / 指定用户 */
  targetType: "all" | "role" | "user";
  /** 角色名（targetType=role 时必填） */
  targetRole?: string | undefined;
  /** 用户 ID（targetType=user 时必填） */
  targetUserId?: string | undefined;
}

/**
 * 解析 adminSend 的目标用户 ID 集合（all / role / user）。
 *
 * 规则：禁用用户不接收广播；指定用户不存在时抛 NOT_FOUND（不做静默空发送）。
 *
 * @param input - 受众解析入参
 * @returns 目标用户 ID 数组（可能为空：角色下无可用用户）
 */
async function resolveSendTargetIds(input: SendTargetInput): Promise<string[]> {
  const [{ and, eq }, { db }, { users }] = await Promise.all([
    import("drizzle-orm"),
    import("@/db"),
    import("@/db/schema/users"),
  ]);

  if (input.targetType === "all") {
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.banned, false));
    return rows.map((row) => row.id);
  }
  if (input.targetType === "role") {
    if (!input.targetRole) {
      throw new errorFactories.BAD_REQUEST({ message: "targetType=role 时必须提供 targetRole" });
    }
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, input.targetRole), eq(users.banned, false)));
    return rows.map((row) => row.id);
  }
  if (!input.targetUserId) {
    throw new errorFactories.BAD_REQUEST({ message: "targetType=user 时必须提供 targetUserId" });
  }
  const [target] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, input.targetUserId))
    .limit(1);
  if (!target) {
    throw new errorFactories.NOT_FOUND({ message: "目标用户不存在" });
  }
  return [target.id];
}

/**
 * 分批写入站内通知（每批 ≤ {@link SEND_BATCH_SIZE}），返回实际创建条数。
 *
 * @param params - 收件人 ID 与通知内容
 * @returns 实际写入条数（空收件人返回 0）
 */
async function insertNotificationBatches(params: {
  userIds: readonly string[];
  type: CreateNotificationsInput["type"];
  title: string;
  content: string;
  link?: string | undefined;
}): Promise<number> {
  const { createNotifications } = await import("@/data/notifications");
  let created = 0;
  for (let offset = 0; offset < params.userIds.length; offset += SEND_BATCH_SIZE) {
    created += await createNotifications({
      userIds: params.userIds.slice(offset, offset + SEND_BATCH_SIZE),
      type: params.type,
      title: params.title,
      content: params.content,
      link: params.link,
    });
  }
  return created;
}

/**
 * Notifications 契约实现。
 *
 * list / unreadCount / markRead / markAllRead 仅需登录；adminSend 要求
 * `notifications.edit`（Admin 专属权限点）。
 */
export const notifications = impl.router({
  list: proc.list.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const { listNotifications } = await import("@/data/notifications");
    const { page, pageSize } = normalizePagination(input);
    const result = await listNotifications({
      userId: context.user!.id,
      page,
      pageSize,
      // DAL 以「缺省 = 全部」表达 all，避免把 all 扩进 DAL 类型面
      ...(input.readFilter === undefined || input.readFilter === "all"
        ? {}
        : { readFilter: input.readFilter }),
    });
    const items = result.items.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      content: n.content,
      link: n.link,
      isRead: n.isRead,
      createdAt: n.createdAt.toISOString(),
    }));
    // 契约输出为 `{ items, total, page, pageSize }`（与 users 域统一分页形状）。
    return {
      items,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
  }),

  unreadCount: proc.unreadCount.use(requireAuthMiddleware).handler(async ({ context }) => {
    const { countUnreadNotifications } = await import("@/data/notifications");
    const count = await countUnreadNotifications(context.user!.id);
    return { count };
  }),

  markRead: proc.markRead.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const { markNotificationRead } = await import("@/data/notifications");
    const ok = await markNotificationRead(input.id, context.user!.id);
    if (!ok) {
      // 非本人 / 不存在 → 404 模糊（不泄露他人通知存在性）
      throw new errorFactories.NOT_FOUND({ message: "通知不存在" });
    }
    return { ok: true };
  }),

  markAllRead: proc.markAllRead.use(requireAuthMiddleware).handler(async ({ context }) => {
    const { markAllNotificationsRead } = await import("@/data/notifications");
    const affected = await markAllNotificationsRead(context.user!.id);
    return { affected };
  }),

  adminSend: proc.adminSend.use(requirePermission()).handler(async ({ input }) => {
    const targetIds = await resolveSendTargetIds(input);
    // 分批写入：实际创建条数即受众去重后的接收数（空受众返回 0）
    const sent = await insertNotificationBatches({
      userIds: targetIds,
      type: input.type,
      title: input.title,
      content: input.content,
      link: input.link,
    });
    return { sent };
  }),
});
