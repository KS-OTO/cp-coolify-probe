/**
 * 通知域 App REST 契约（P3-04：APP API-36 / API-37）。
 *
 * 依据：APP `06_更新_反馈_诊断_社区.md:233-313`；`tasks/plan.md` P3-04。
 * 路径取 APP 册原文 `/v1/notifications`，挂载处补 `/api` 前缀。
 *
 * @remarks
 * 通知正文只回 messageKey（`title`/`body`），不含域名、pattern 与命中明细；
 * `unreadCount` 与列表分页独立，且与列表同一 `scope` 口径。
 */
import { oc } from "@orpc/contract";

import "@orpc/openapi/extensions/route";
import { z } from "zod";

import {
  NOTIFICATION_KINDS,
  NOTIFICATION_PAGE_SIZE_MAX,
  NOTIFICATION_SEVERITIES,
  NOTIFICATION_SCOPES,
  NOTIFICATION_SOURCES,
} from "@/lib/contract/app-notifications";

import { SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN } from "../rule-data/openapi-base";

/** 通知域错误码 */
export const NOTIFICATION_ERROR_CODES = {
  notAuthenticated: "EC-03",
  forbidden: "EC-29",
  malformed: "EC-54",
  paramInvalid: "EC-55",
  rateLimited: "RATE_LIMITED",
  unavailable: "EC-901",
} as const;

/** 域错误码 → 对外消息（`RATE_LIMITED` 别名映射到 `EC-05`） */
export const notificationErrors = {
  [NOTIFICATION_ERROR_CODES.notAuthenticated]: { message: "未携带任何有效凭证" },
  [NOTIFICATION_ERROR_CODES.forbidden]: { message: "仅主控可查看账号级通知" },
  [NOTIFICATION_ERROR_CODES.malformed]: { message: "缺少必填字段" },
  [NOTIFICATION_ERROR_CODES.paramInvalid]: { message: "参数非法" },
  [NOTIFICATION_ERROR_CODES.rateLimited]: { message: "触发限流" },
  [NOTIFICATION_ERROR_CODES.unavailable]: { message: "服务暂不可用" },
} as const;

/** 域错误码 → HTTP 状态 */
export const NOTIFICATION_ERROR_STATUS_MAP = {
  [NOTIFICATION_ERROR_CODES.notAuthenticated]: 401,
  [NOTIFICATION_ERROR_CODES.forbidden]: 403,
  [NOTIFICATION_ERROR_CODES.malformed]: 400,
  [NOTIFICATION_ERROR_CODES.paramInvalid]: 422,
  [NOTIFICATION_ERROR_CODES.rateLimited]: 429,
  [NOTIFICATION_ERROR_CODES.unavailable]: 503,
} as const;

/** 双通道安全方案（设备令牌 + 账号 JWT） */
function dualAuthSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return {
    ...current,
    security: [{ [SECURITY_DEVICE_TOKEN]: [] }, { [SECURITY_APP_JWT]: [] }],
  };
}

/** 列表输入（query） */
const listInputSchema = z.object({
  scope: z.enum(NOTIFICATION_SCOPES).optional(),
  kind: z.enum(NOTIFICATION_KINDS).optional(),
  unreadOnly: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((value) => value === true || value === "true")
    .optional(),
  cursor: z.string().min(1).max(512).optional(),
});

/** 通知项 */
const itemSchema = z.object({
  notificationId: z.string(),
  kind: z.enum(NOTIFICATION_KINDS),
  title: z.string(),
  body: z.string(),
  deepLink: z.string().nullable(),
  read: z.boolean(),
  source: z.enum(NOTIFICATION_SOURCES),
  severity: z.enum(NOTIFICATION_SEVERITIES),
  relatedEntityId: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
});

/** 列表输出 */
const listOutputSchema = z.object({
  items: z.array(itemSchema),
  nextCursor: z.string().nullable(),
  unreadCount: z.number().int().nonnegative(),
});

/** 标记已读输入（body） */
const markReadInputSchema = z.object({
  ids: z.array(z.string()).optional(),
  all: z.boolean().optional(),
  read: z.boolean().optional(),
});

/** 标记已读输出 */
const markReadOutputSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  replayed: z.boolean(),
});

/** 通知域契约 */
export const notificationsContract = {
  listNotifications: oc
    .route({
      method: "GET",
      path: "/api/v1/notifications",
      successStatus: 200,
      summary: "通知列表与未读数（API-36）",
      description: `双通道（设备令牌 / 账号 JWT）。\`scope=self\`（缺省）只含账号级通知与本设备通知，\`scope=group\` 含账号下全部且**仅主控**（子设备 403 \`EC-29\`）。单页固定 ${NOTIFICATION_PAGE_SIZE_MAX} 条，游标不透明且须属当前账号与 scope（非法 422 \`EC-55\`）。通知保留 30 天，过期即不可见；正文为 messageKey，不含域名与命中明细。`,
      tags: ["notifications"],
      spec: dualAuthSpec,
    })
    .input(listInputSchema)
    .output(listOutputSchema),

  markRead: oc
    .route({
      method: "PATCH",
      path: "/api/v1/notifications",
      successStatus: 200,
      summary: "标记已读 / 未读（API-37）",
      description:
        "双通道。`ids` 与 `all` 二选一（同缺或同给 422 `EC-55`）；`ids` 1~200，须全部属于调用方可见范围（否则 403 `EC-29`）；`all=true` 只影响 `self` 范围。缺 `read` 为 400 `EC-54`。按 id 自然幂等：重复标记返回 200 且 `updatedCount=0`。",
      tags: ["notifications"],
      spec: dualAuthSpec,
    })
    .input(markReadInputSchema)
    .output(markReadOutputSchema),
};
