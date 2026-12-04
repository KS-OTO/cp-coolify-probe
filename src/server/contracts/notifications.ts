/**
 * Notifications oRPC Contract（契约 §7.2.8）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 * 消费端：U/A 端顶部栏铃铛共用同一组端点（★P1-5）。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import {
  commonErrors,
  idParamSchema,
  paginationInputSchema,
  successOutputSchema,
} from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** 站内通知 DTO */
export const notificationSchema = z
  .object({
    id: z
      .string()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("通知 ID"),
    type: z.enum(["system", "security", "todo"]).describe("通知类型"),
    title: z
      .string()
      .meta({ examples: ["系统维护通知"] })
      .describe("标题"),
    content: z
      .string()
      .meta({ examples: ["系统将于 2026-01-20 02:00 开始维护，预计持续 1 小时。"] })
      .describe("内容"),
    link: z
      .string()
      .nullable()
      .meta({ examples: ["/announcements/20260120-maintenance"] })
      .describe("跳转链接（可空）"),
    isRead: z
      .boolean()
      .meta({ examples: [false] })
      .describe("是否已读"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("创建时间"),
  })
  .meta({ id: "NotificationItem" });

/** 我的通知列表响应 */
export const notificationListOutputSchema = z
  .object({
    items: z.array(notificationSchema).describe("通知列表"),
    total: z.number().int().nonnegative().describe("总条数"),
    page: z.number().int().positive().describe("当前页"),
    pageSize: z.number().int().positive().describe("每页条数"),
  })
  .describe("通知分页响应");

/** 管理员发送通知入参 */
export const adminSendNotificationInputSchema = z
  .object({
    targetType: z
      .enum(["all", "role", "user"])
      .meta({ examples: ["role"] })
      .describe("发送目标类型"),
    targetRole: z
      .string()
      .max(64)
      .optional()
      .meta({ examples: ["normal-user"] })
      .describe("目标角色（targetType=role 时必填）"),
    targetUserId: z
      .string()
      .optional()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("目标用户 ID（targetType=user 时必填）"),
    title: z
      .string()
      .min(1)
      .max(100)
      .meta({ examples: ["系统维护通知"] })
      .describe("通知标题"),
    content: z
      .string()
      .min(1)
      .max(2000)
      .meta({ examples: ["系统将于 2026-01-20 02:00 开始维护，预计持续 1 小时，请提前保存工作。"] })
      .describe("通知内容"),
    link: z
      .string()
      .max(500)
      .optional()
      .meta({ examples: ["/announcements/20260120-maintenance"] })
      .describe("跳转链接"),
    type: z
      .enum(["system", "security", "todo"])
      .meta({ examples: ["system"] })
      .describe("通知类型"),
  })
  .meta({
    examples: [
      {
        targetType: "role",
        targetRole: "normal-user",
        title: "系统维护通知",
        content: "系统将于 2026-01-20 02:00 开始维护，预计持续 1 小时，请提前保存工作。",
        link: "/announcements/20260120-maintenance",
        type: "system",
      },
    ],
  });

/** Notifications 契约集合 */
export const notificationsContract = {
  list: oc
    .route({
      method: "GET",
      path: "/notifications",
      summary: "我的通知分页（仅本人）",
      description:
        "分页返回当前登录用户自己的站内通知列表（按创建时间倒序）。权限：仅需登录，无需额外权限点。副作用：无（只读查询）。约束：仅能查看本人通知，支持 page/pageSize 分页；`readFilter`（all/unread/read）在**服务端**过滤，`total` 随之变化（与筛选后的条数一致）。",
      successDescription: "本人通知分页列表响应",
      tags: ["notifications"],
      spec: protectedSpec,
    })
    .input(
      paginationInputSchema.extend({
        readFilter: z
          .enum(["all", "unread", "read"])
          .default("all")
          .describe("已读状态筛选（服务端过滤；缺省 all）"),
      }),
    )
    .output(notificationListOutputSchema)
    .errors(commonErrors),

  unreadCount: oc
    .route({
      method: "GET",
      path: "/notifications/unread-count",
      summary: "未读计数（顶部铃铛徽标）",
      description:
        "统计当前登录用户未读站内通知的总数，供 U/A 端顶部栏铃铛徽标展示。权限：仅需登录，无需额外权限点。副作用：无（只读查询，不产生审计）。约束：仅统计本人通知，未读数为非负整数。",
      successDescription: "未读通知计数响应",
      tags: ["notifications"],
      spec: protectedSpec,
    })
    .output(z.object({ count: z.number().int().nonnegative().describe("未读通知数") }))
    .errors(commonErrors),

  markRead: oc
    .route({
      method: "POST",
      path: "/notifications/{id}/read",
      summary: "标记已读（本人）",
      description:
        "将指定 ID 的站内通知标记为已读。权限：仅需登录，无需额外权限点。副作用：写操作，经 auditWriteMiddleware 落审计。约束：仅能操作本人通知，越权访问返回 404 模糊错误。",
      successDescription: "标记已读成功响应",
      tags: ["notifications"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(successOutputSchema)
    .errors(commonErrors),

  markAllRead: oc
    .route({
      method: "POST",
      path: "/notifications/mark-all-read",
      summary: "全部已读",
      description:
        "将当前登录用户的全部未读站内通知批量标记为已读。权限：仅需登录，无需额外权限点。副作用：写操作，经 auditWriteMiddleware 落审计。约束：仅作用于本人通知，幂等可重复调用。",
      successDescription: "批量已读的生效条数响应",
      tags: ["notifications"],
      spec: protectedSpec,
    })
    .output(z.object({ affected: z.number().int().nonnegative().describe("生效条数") }))
    .errors(commonErrors),

  adminSend: oc
    .route({
      method: "POST",
      path: "/notifications/send",
      summary: "管理员发送站内通知（目标用户/角色/全部）",
      description:
        "管理员向指定目标批量发送站内通知，支持三种目标类型：全部用户（all）、指定角色（role）、指定用户（user）。权限：需 notifications.edit 权限点（Admin 专属）。副作用：写操作，为目标用户逐条创建通知并经 auditWriteMiddleware 落审计。约束：targetType=role 时 targetRole 必填，targetType=user 时 targetUserId 必填；标题最长 100 字符，内容最长 2000 字符。",
      successDescription: "实际发送的通知条数响应",
      tags: ["notifications"],
      spec: protectedSpec,
    })
    .input(adminSendNotificationInputSchema)
    .output(z.object({ sent: z.number().int().nonnegative().describe("发送条数") }))
    .errors(commonErrors),
};
