/**
 * 内容运营输入 Schema（S1 接缝，zod 唯一校验源）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §4.2 / §5.2
 *
 * - 输入 Schema 归属本文件；输出 DTO 归属 src/server/contracts/content.ts
 * - 分页/PageResult 共享形状复用 src/server/schemas/common.ts（禁止重复定义）
 */
import { z } from "zod";

/** 消费渠道（单源：db schema / oRPC contracts 复用，防漂移） */
export const channelValues = ["web", "api"] as const;
export type ContentChannel = (typeof channelValues)[number];

/** 运营位媒体模式 */
export const mediaModeValues = ["image", "image_video"] as const;
export type MediaMode = (typeof mediaModeValues)[number];

/** Banner 跳转类型 */
export const bannerLinkTypeValues = ["none", "url", "internal", "announcement"] as const;
export type BannerLinkType = (typeof bannerLinkTypeValues)[number];

/** Banner 跳转打开方式 */
export const bannerLinkTargetValues = ["_self", "_blank"] as const;
export type BannerLinkTarget = (typeof bannerLinkTargetValues)[number];

/** 动态媒体类型 */
export const mediaTypeValues = ["image", "video"] as const;
export type MediaType = (typeof mediaTypeValues)[number];

/** 公告内容形式 */
export const announcementContentTypeValues = ["alert", "rich"] as const;
export type AnnouncementContentType = (typeof announcementContentTypeValues)[number];

/** alert 公告变体（对齐 shadcn Alert） */
export const alertVariantValues = ["info", "warning", "error", "success"] as const;
export type AlertVariant = (typeof alertVariantValues)[number];

import { PaginationSchema } from "@/schemas/common";

/** 消费渠道（与 db/schema/content.ts 枚举一致；可扩展） */
export const contentChannelSchema = z.enum(["web", "api"]);

/** 消费渠道数组（部分更新变体：无 default，缺省=保留现有） */
const ChannelsUpdate = z
  .array(contentChannelSchema)
  .min(1)
  .transform((channels) => [...new Set(channels)])
  .optional();

/** 消费渠道数组（非空 + 去重，OCR low：防 ['web','web'] 冗余入库） */
const Channels = z
  .array(contentChannelSchema)
  .min(1)
  .default(["web", "api"])
  .transform((channels) => [...new Set(channels)]);

/** https URL（仅 https，CSP 一致；http 媒体必然破图，直接拒绝） */
const HttpsUrl = z
  .string()
  .trim()
  .pipe(z.url())
  .refine((v) => /^https:\/\//i.test(v), {
    message: "仅支持 https 地址",
  });

/**
 * 可见角色数组：非空、去重、≤50；null=全部角色可见（"不限制"由前端提交 null）；
 * 缺省（undefined）= 不限制（Action 层归一 null）。
 *
 * 空数组拒绝（[] ∩ 任何角色 = 无人可见的死内容）。
 */
const VisibleRoles = z
  .array(z.string().trim().min(1))
  .max(50)
  .min(1, { message: "角色数组不可为空；不限制请传 null" })
  .transform((roles) => [...new Set(roles)])
  .nullable()
  .optional();

/** 时间窗校验（starts_at < ends_at，二者都存在时） */
const windowRefine = (data: {
  startsAt?: string | null | undefined;
  endsAt?: string | null | undefined;
}) => {
  if (
    data.startsAt &&
    data.endsAt &&
    new Date(data.endsAt).getTime() <= new Date(data.startsAt).getTime()
  ) {
    return { code: "custom" as const, path: ["endsAt"], message: "结束时间必须晚于开始时间" };
  }
  return true;
};

/** NanoID 形状（21 字符 URL-safe） */
const NANOID_REGEXP = /^[A-Za-z0-9_-]{21}$/;

/** 跳转值校验 issue 形状（与 zod ctx.addIssue 兼容） */
type LinkValueIssue = { code: "custom"; path: string[]; message: string };

/**
 * 跳转值按 link_type 条件校验（S1-06）。
 *
 * - none → 必须为空
 * - url → https
 * - internal → 以 / 开头、拒绝 // 与反斜杠
 * - announcement → NanoID 形状
 *
 * @param linkType - 跳转类型
 * @param linkValue - 跳转值（已 trim）
 * @returns 校验失败返回 issue；通过返回 null
 */
function validateLinkValue(
  linkType: "none" | "url" | "internal" | "announcement",
  linkValue: string,
): LinkValueIssue | null {
  if (linkType === "url") {
    if (!/^https:\/\//i.test(linkValue)) {
      return { code: "custom", path: ["linkValue"], message: "url 跳转必须为 https 地址" };
    }
  } else if (linkType === "internal") {
    if (!linkValue.startsWith("/") || linkValue.startsWith("//") || linkValue.includes("\\")) {
      return {
        code: "custom",
        path: ["linkValue"],
        message: "内部路径必须以 / 开头（拒绝 // 与反斜杠）",
      };
    }
  } else if (linkType === "announcement") {
    if (!NANOID_REGEXP.test(linkValue)) {
      return { code: "custom", path: ["linkValue"], message: "公告 ID 格式非法" };
    }
  } else if (linkValue) {
    return { code: "custom", path: ["linkValue"], message: "无跳转时不允许填写跳转值" };
  }
  return null;
}

/**
 * Banner 创建/更新入参 Schema。
 *
 * 联动约束（superRefine）：
 * - link_type=none → link_value 必须为空
 * - link_type=url → link_value 必填且为 https
 * - link_type=internal → link_value 必填、以 / 开头、拒绝 // 与 \ 变体
 * - link_type=announcement → link_value 必填且为 NanoID 形状
 * - media_url ↔ media_type 同存同空
 * - 运营位一致性（placement.channel ∈ channels / media_modes）由 Action 层
 *   联合校验（需查库），不在此处
 */
export const BannerInputSchema = z
  .object({
    title: z.string().trim().min(1, "标题必填").max(100),
    placementId: z.string().trim().min(1, "运营位必选"),
    imageUrl: HttpsUrl,
    mediaUrl: HttpsUrl.nullable().optional(),
    mediaType: z.enum(["image", "video"]).nullable().optional(),
    linkType: z.enum(["none", "url", "internal", "announcement"]).default("none"),
    linkValue: z.string().trim().max(500).nullable().optional(),
    linkTarget: z.enum(["_self", "_blank"]).default("_self"),
    channels: Channels,
    visibleToRoles: VisibleRoles,
    sortOrder: z.number().int().min(0).max(9999).default(0),
    isActive: z.boolean().default(true),
    startsAt: z.iso.datetime().nullable().optional(),
    endsAt: z.iso.datetime().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    // linkValue 按 linkType 条件必填（独立函数，防圈复杂度）
    const linkIssue = validateLinkValue(data.linkType, data.linkValue?.trim() ?? "");
    if (linkIssue) ctx.addIssue(linkIssue);
    // mediaUrl ↔ mediaType 同存同空
    const hasMediaUrl = Boolean(data.mediaUrl);
    const hasMediaType = Boolean(data.mediaType);
    if (hasMediaUrl !== hasMediaType) {
      ctx.addIssue({
        code: "custom",
        path: ["mediaType"],
        message: "动态媒体地址与类型必须同时填写或同时留空",
      });
    }
    // 时间窗先后
    const windowIssue = windowRefine(data);
    if (windowIssue !== true) ctx.addIssue(windowIssue);
  });

/**
 * 公告创建/更新入参 Schema。
 *
 * - content_type=alert → content ≤ 500 且 alert_variant 必填
 * - content_type=rich → content ≤ 50000（sanitize 后非空由 Action 层保证）
 */
export const AnnouncementInputSchema = z
  .object({
    title: z.string().trim().min(1, "标题必填").max(100),
    contentType: z.enum(["alert", "rich"]),
    content: z.string().trim().min(1, "内容必填").max(50000),
    alertVariant: z.enum(["info", "warning", "error", "success"]).nullable().optional(),
    isPinned: z.boolean().default(false),
    channels: Channels,
    visibleToRoles: VisibleRoles,
    isActive: z.boolean().default(true),
    startsAt: z.iso.datetime().nullable().optional(),
    endsAt: z.iso.datetime().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.contentType === "alert") {
      if (data.content.length > 500) {
        ctx.addIssue({ code: "custom", path: ["content"], message: "alert 公告描述不超过 500 字" });
      }
      if (!data.alertVariant) {
        ctx.addIssue({ code: "custom", path: ["alertVariant"], message: "alert 公告必须选择变体" });
      }
    } else if (data.alertVariant) {
      ctx.addIssue({ code: "custom", path: ["alertVariant"], message: "rich 公告不需要变体" });
    }
    const windowIssue = windowRefine(data);
    if (windowIssue !== true) ctx.addIssue(windowIssue);
  });

/**
 * Banner 部分更新入参（PATCH 合并语义，OCR medium）。
 *
 * - 全字段可选、无 default（防缺省字段被默认值注入覆盖现有数据）
 * - handler 以库中现有值补全缺省字段后做全量校验
 * - nullable 字段（mediaUrl/mediaType/linkValue/visibleToRoles/startsAt/endsAt）：
 *   显式 null = 清空；缺省 = 保留现有
 */
export const BannerUpdateInputSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  placementId: z.string().min(1).optional(),
  imageUrl: HttpsUrl.optional(),
  mediaUrl: HttpsUrl.nullable().optional(),
  mediaType: z.enum(["image", "video"]).nullable().optional(),
  linkType: z.enum(["none", "url", "internal", "announcement"]).optional(),
  linkValue: z.string().trim().max(500).nullable().optional(),
  linkTarget: z.enum(["_self", "_blank"]).optional(),
  channels: ChannelsUpdate,
  visibleToRoles: VisibleRoles,
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isActive: z.boolean().optional(),
  startsAt: z.iso.datetime().nullable().optional(),
  endsAt: z.iso.datetime().nullable().optional(),
});

/**
 * 公告部分更新入参（PATCH 合并语义，语义同 BannerUpdateInputSchema）。
 */
export const AnnouncementUpdateInputSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  contentType: z.enum(["alert", "rich"]).optional(),
  content: z.string().trim().min(1).max(50000).optional(),
  alertVariant: z.enum(["info", "warning", "error", "success"]).nullable().optional(),
  isPinned: z.boolean().optional(),
  channels: ChannelsUpdate,
  visibleToRoles: VisibleRoles,
  isActive: z.boolean().optional(),
  startsAt: z.iso.datetime().nullable().optional(),
  endsAt: z.iso.datetime().nullable().optional(),
});

/** 派生状态筛选值（status → SQL 谓词映射见需求文档 §4.2 映射表） */
export const contentStatusSchema = z
  .enum(["all", "inactive", "upcoming", "active", "expired"])
  .default("all");

/**
 * 列表分页/筛选入参（adminListBanners / adminListAnnouncements 共用）。
 *
 * page/pageSize 复用共享 PaginationSchema（coerce + ≤100，全库一致）。
 */
export const ContentQuerySchema = PaginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: contentStatusSchema,
  channel: contentChannelSchema.optional(),
  placementId: z.string().trim().optional(),
  contentType: z.enum(["alert", "rich"]).optional(),
});
