/**
 * 管理员消息通知 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/notifications.ts：鉴权（authMiddleware
 * → requireAuthMiddleware）、审计（auditWriteMiddleware）全部由 procedure
 * 中间件链接管，本文件只做：
 *
 * - 入参透传 / 本地校验（契约 paginationInputSchema 无 status 维度，故保留
 *   AdminListNotificationsSchema 本地校验）
 * - ORPCError → ActionResult 错误码映射（toActionResult）
 * - 组合壳数据拼装（adminListNotifications：list + unreadCount 并行 + status
 *   内存过滤，data 键名 items/total/page/pageSize/unreadCount 对齐页面消费，
 *   勿改名）
 *
 * 错误映射表：UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / BAD_REQUEST /
 * RATE_LIMITED 原样透传，其余 ORPCError 归一 INTERNAL_ERROR。
 */
"use server";

import { headers } from "next/headers";

import { z } from "zod";

import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { serverClient } from "@/lib/api/orpc.server";
import { getCachedSession } from "@/lib/auth/cached-session";
import { resolveClientIp } from "@/lib/net/client-ip";
import { PaginationSchema } from "@/schemas/common";

import { toActionResult, type ActionResult } from "./action-result";

/** 通知列表查询入参（分页 + 状态筛选） */
const AdminListNotificationsSchema = PaginationSchema.extend({
  status: z.enum(["all", "unread", "read"]).default("all").describe("已读状态筛选"),
});

/**
 * 管理员获取本人通知分页列表（组合壳：serverClient.notifications.list +
 * unreadCount 并行）。
 *
 * 契约 list 的 `readFilter` 在 DAL 的 SQL 层过滤（total 与筛选结果一致），
 * 本层不再对当前页做内存过滤——否则会出现「角标有未读、Tab 列表为空」的
 * 假结论。data 键名与页面消费对齐（NotificationItem[] ISO 序列化
 * createdAt 已由 procedure 输出），勿改名。
 *
 * @param input - 分页参数 + 已读状态筛选（all / unread / read，服务端过滤）
 * @returns 分页结果 + unreadCount
 */
export async function adminListNotifications(input: unknown): Promise<ActionResult> {
  const parsed = AdminListNotificationsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "查询参数无效" } };
  }

  try {
    const { page, pageSize, status } = parsed.data;
    // P2-7：list 与 unreadCount 并行（跨洋 +1 RTT 消除）
    const [result, { count: unreadCount }] = await Promise.all([
      serverClient.notifications.list({ page, pageSize, readFilter: status }),
      serverClient.notifications.unreadCount(),
    ]);
    const items = result.items;
    return {
      ok: true,
      data: {
        items,
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        unreadCount,
      },
    };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员标记单条通知已读（薄壳：serverClient.notifications.markRead）。
 *
 * 归属校验（越权/不存在 → 404 模糊）与写审计（auditWriteMiddleware
 * UPDATE）均由 procedure 接管。
 *
 * @param id - 通知 ID
 * @returns 操作结果
 */
export async function adminMarkNotificationRead(id: string): Promise<ActionResult> {
  try {
    if (!id || typeof id !== "string") {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: "无效的通知 ID" } };
    }
    await serverClient.notifications.markRead({ id });
    return { ok: true };
  } catch (e) {
    return toActionResult(e, "操作失败");
  }
}

/**
 * 管理员全部标记已读（薄壳：serverClient.notifications.markAllRead）。
 *
 * 仅本人范围与写审计由 procedure 接管。
 *
 * @returns 生效条数 affected
 */
export async function adminMarkAllNotificationsRead(): Promise<ActionResult> {
  try {
    const { affected } = await serverClient.notifications.markAllRead();
    return { ok: true, data: { affected } };
  } catch (e) {
    return toActionResult(e, "操作失败");
  }
}

/** 广播级别 → 通知类型（通知表无 level 列，按语义就近落 type） */
const LEVEL_TO_TYPE = {
  info: "system",
  warning: "todo",
  critical: "security",
} as const;

/** 广播级别（info 常规 / warning 待办提醒 / critical 安全告警） */
export type NotificationLevel = keyof typeof LEVEL_TO_TYPE;

/** 发送受众（三选一，映射 procedure 的 targetType/targetRole/targetUserId） */
export type NotificationAudience =
  | { kind: "all" }
  | { kind: "role"; role: string }
  | { kind: "user"; userId: string };

/**
 * 发送通知入参。
 *
 * title 上限 100 对齐契约 `notificationsContract.adminSend`（OpenAPI 已固化），
 * 超出会在 procedure 层被判 VALIDATION_ERROR；body 用 `content` 语义（≤2000）。
 */
const AdminSendNotificationSchema = z.object({
  title: z.string().trim().min(1, "标题不能为空").max(100, "标题最多 100 字"),
  body: z.string().trim().min(1, "正文不能为空").max(2000, "正文最多 2000 字"),
  audience: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("all") }),
    z.object({ kind: z.literal("role"), role: z.string().trim().min(1, "请选择角色") }),
    z.object({ kind: z.literal("user"), userId: z.string().trim().min(1, "请选择用户") }),
  ]),
  level: z.enum(["info", "warning", "critical"]),
});

/** 审计摘要里的受众描述（只含标识，不含正文） */
function audienceLabel(audience: NotificationAudience): string {
  if (audience.kind === "role") return `角色 ${audience.role}`;
  if (audience.kind === "user") return `用户 ${audience.userId}`;
  return "全体用户";
}

/**
 * 按受众调用 procedure 发送（分批在 procedure 内完成）。
 *
 * @param input - 已校验的标题/正文/受众/级别
 * @returns 实际创建条数（受众为空时 0）
 */
async function sendByAudience(input: {
  title: string;
  body: string;
  audience: NotificationAudience;
  level: NotificationLevel;
}): Promise<{ created: number }> {
  const base = {
    type: LEVEL_TO_TYPE[input.level],
    title: input.title,
    content: input.body,
  } as const;
  const { audience } = input;
  const { sent } =
    audience.kind === "all"
      ? await serverClient.notifications.adminSend({ ...base, targetType: "all" })
      : audience.kind === "role"
        ? await serverClient.notifications.adminSend({
            ...base,
            targetType: "role",
            targetRole: audience.role,
          })
        : await serverClient.notifications.adminSend({
            ...base,
            targetType: "user",
            targetUserId: audience.userId,
          });
  return { created: sent };
}

/** 已校验的发送入参 */
type SendNotificationInput = z.infer<typeof AdminSendNotificationSchema>;

/** 审计里的操作者快照（来自 session.user） */
interface AuditActor {
  id?: string | null;
  name?: string | null;
  role?: string | null;
}

/**
 * 写发送审计（`notification.send`）。
 *
 * metadata 只记受众标识 / 级别 / 实际人数，**不记标题与正文**。
 *
 * @param params - 已校验入参、实际创建条数、操作者与来源 IP
 */
async function auditNotificationSend(params: {
  input: SendNotificationInput;
  created: number;
  actor?: AuditActor | null | undefined;
  ip?: string | null | undefined;
}): Promise<void> {
  const { input, created, actor, ip } = params;
  await writeOperationAudit({
    action: "notification.send",
    resource: "notification",
    summary: `发送通知（${audienceLabel(input.audience)}，${created} 人）`,
    userId: actor?.id ?? undefined,
    userName: actor?.name ?? undefined,
    actorRole: actor?.role ?? undefined,
    ip: ip ?? undefined,
    metadata: { audience: input.audience, level: input.level, created },
  });
}

/**
 * 管理员发送站内通知（all / role / user 三选一）。
 *
 * 权限由 procedure `notifications.adminSend` 的 `requirePermission()` 守卫
 * （Admin 专属 `notifications.edit`）；受众解析、分批插入（每批 ≤500）与
 * 目标用户不存在的 NOT_FOUND 均在 procedure 内完成。
 *
 * 审计 action 固定 `notification.send`，metadata 只记 audience / level /
 * created（**不记正文**，避免敏感内容进入审计日志）。
 *
 * @param input - `{ title, body, audience, level }`（未受信任，先 zod 校验）
 * @returns `{ created }`：实际接收人数
 */
export async function adminSendNotification(input: unknown): Promise<ActionResult> {
  const parsed = AdminSendNotificationSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "发送参数无效" } };
  }

  try {
    const [result, session, requestHeaders] = await Promise.all([
      sendByAudience(parsed.data),
      getCachedSession(),
      headers(),
    ]);
    await auditNotificationSend({
      input: parsed.data,
      created: result.created,
      actor: session?.user,
      ip: resolveClientIp(requestHeaders),
    });
    return { ok: true, data: result };
  } catch (e) {
    return toActionResult(e, "发送失败");
  }
}
