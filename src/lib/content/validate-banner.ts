/**
 * Banner 写入联合校验（Server Actions 与 oRPC 双通道共用，防口径分裂）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §4.2
 *
 * 校验项（S3-07/08）：
 * 1. 运营位存在且启用
 * 2. 运营位渠道 ∈ 提交渠道（channels）
 * 3. 运营位 media_modes=image 时禁止动态媒体
 * 4. link_type=announcement 时目标公告存在且启用
 */
import "server-only";
import type { ContentChannel } from "@/db/schema/content";

/** Banner 写入校验入参（zod 解析后的形状） */
export interface BannerValidationInput {
  placementId: string;
  channels: ContentChannel[];
  mediaType: "image" | "video" | null;
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string | null;
  now: Date;
}

/** 两渠道数组是否存在交集 */
function hasSharedChannel(channels: ContentChannel[], targetChannels: ContentChannel[]): boolean {
  // react-doctor：小数组交集用 Set 替代循环内 includes
  const targetSet = new Set(targetChannels);
  return channels.some((channel) => targetSet.has(channel));
}

/**
 * 执行 Banner 写入联合校验。
 *
 * @param input - 校验入参（已 zod 校验）
 * @returns 校验失败返回错误消息；通过返回 null
 */
export async function validateBannerWrite(input: BannerValidationInput): Promise<string | null> {
  const { getPlacementById, getAnnouncementById } = await import("@/data/content");
  const placement = await getPlacementById(input.placementId);
  if (!placement || !placement.isActive) {
    return "运营位不存在或已停用";
  }
  if (!input.channels.includes(placement.channel)) {
    return `运营位渠道（${placement.channel}）必须包含在消费渠道中`;
  }
  if (placement.mediaModes === "image" && input.mediaType) {
    return "该运营位不支持动态媒体";
  }
  if (input.linkType === "announcement" && input.linkValue) {
    return validateAnnouncementTarget(
      input.linkValue,
      input.channels,
      input.now,
      getAnnouncementById,
    );
  }
  return null;
}

/** 公告跳转目标校验（存在 + 启用 + 渠道共享） */
async function validateAnnouncementTarget(
  linkValue: string,
  channels: ContentChannel[],
  now: Date,
  getAnnouncementById: (
    id: string,
    now: Date,
  ) => Promise<{
    isActive: boolean;
    channels: ContentChannel[];
    startsAt: string | null;
    endsAt: string | null;
  } | null>,
): Promise<string | null> {
  const target = await getAnnouncementById(linkValue, now);
  if (!target || !target.isActive) {
    return "关联的公告不存在或未启用";
  }
  // 展示窗口（start 闭 / end 开）——仅 is_active 不足以防跳转死链（OCR medium）
  if (target.startsAt && new Date(target.startsAt) > now) {
    return "关联的公告尚未到展示时间";
  }
  if (target.endsAt && new Date(target.endsAt) <= now) {
    return "关联的公告已过展示时间";
  }
  // 目标公告须与 Banner 至少共享一个消费渠道（防 APP 端跳转 404 死链）
  if (!hasSharedChannel(channels, target.channels)) {
    return "关联的公告与当前 Banner 无共享消费渠道";
  }
  return null;
}

import { z } from "zod";

import type { AnnouncementWriteInput, BannerWriteInput } from "@/data/content-types";
import { sanitizeRichHtml } from "@/lib/sanitize";
import type { AnnouncementInputSchema, BannerInputSchema } from "@/schemas/content";

/** Banner 表单 → 校验入参（双通道同源） */
export function toBannerValidationInput(input: z.infer<typeof BannerInputSchema>) {
  return {
    placementId: input.placementId,
    channels: input.channels,
    mediaType: input.mediaType ?? null,
    linkType: input.linkType,
    linkValue: input.linkValue?.trim() ?? null,
    now: new Date(),
  };
}

/** Banner 表单 → DAL 写入入参 */
export function toBannerWriteInput(input: z.infer<typeof BannerInputSchema>): BannerWriteInput {
  return {
    title: input.title,
    placementId: input.placementId,
    imageUrl: input.imageUrl,
    mediaUrl: input.mediaUrl ?? null,
    mediaType: input.mediaType ?? null,
    linkType: input.linkType,
    linkValue: input.linkValue?.trim() ?? null,
    linkTarget: input.linkTarget,
    channels: input.channels,
    visibleToRoles: input.visibleToRoles ?? null,
    sortOrder: input.sortOrder,
    isActive: input.isActive,
    startsAt: input.startsAt ? new Date(input.startsAt) : null,
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
  };
}

/** 公告表单 → DAL 写入入参（rich 正文 sanitize 后入库） */
export function toAnnouncementWriteInput(
  input: z.infer<typeof AnnouncementInputSchema>,
): AnnouncementWriteInput {
  return {
    title: input.title,
    contentType: input.contentType,
    content: input.contentType === "rich" ? sanitizeRichHtml(input.content) : input.content,
    alertVariant: input.alertVariant ?? null,
    isPinned: input.isPinned,
    channels: input.channels,
    visibleToRoles: input.visibleToRoles ?? null,
    isActive: input.isActive,
    startsAt: input.startsAt ? new Date(input.startsAt) : null,
    endsAt: input.endsAt ? new Date(input.endsAt) : null,
  };
}
