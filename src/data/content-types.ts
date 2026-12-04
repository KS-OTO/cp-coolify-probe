/**
 * 内容运营 DTO 与共享类型（拆分自 content.ts，防单文件超限）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md
 */
import type { ContentChannel } from "@/db/schema/content";
import type { DisplayStatus } from "@/lib/content/consumption";

/** 运营位 DTO（管理端 + 下拉） */
export interface PlacementDTO {
  id: string;
  code: string;
  name: string;
  description: string | null;
  channel: ContentChannel;
  width: number;
  height: number;
  mediaModes: "image" | "image_video";
  isActive: boolean;
  sortOrder: number;
}

/** 公开 Banner DTO（含运营位尺寸规格，供 APP 端布局） */
export interface BannerPublicDTO {
  id: string;
  title: string;
  imageUrl: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string | null;
  linkTarget: "_self" | "_blank";
  placement: { code: string; width: number; height: number; mediaModes: "image" | "image_video" };
}

/** 管理端 Banner 行（含消费范围与派生状态） */
export interface BannerAdminDTO extends BannerPublicDTO {
  placementId: string;
  channels: ContentChannel[];
  visibleToRoles: string[] | null;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: DisplayStatus;
  createdAt: string;
}

/** 公开公告列表项（不含正文） */
export interface AnnouncementPublicListItem {
  id: string;
  title: string;
  contentType: "alert" | "rich";
  alertVariant: "info" | "warning" | "error" | "success" | null;
  isPinned: boolean;
  createdAt: string;
}

/** 公开公告详情（rich 为入库已净化值，渲染前由调用方再次净化） */
export interface AnnouncementPublicDetail extends AnnouncementPublicListItem {
  content: string;
}

/** 管理端公告行（含消费范围与派生状态） */
export interface AnnouncementAdminDTO extends AnnouncementPublicDetail {
  channels: ContentChannel[];
  visibleToRoles: string[] | null;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: DisplayStatus;
}

/** 分页结果（对齐 notifications action 先例） */
export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** 列表查询入参（对齐 ContentQuerySchema） */
export interface ContentQuery {
  page: number;
  pageSize: number;
  search?: string | undefined;
  status?: "all" | "inactive" | "upcoming" | "active" | "expired" | undefined;
  channel?: ContentChannel | undefined;
  placementId?: string | undefined;
  contentType?: "alert" | "rich" | undefined;
}

/** Banner 创建/更新入参（Action 层已 zod 校验） */
export interface BannerWriteInput {
  title: string;
  placementId: string;
  imageUrl: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string | null;
  linkTarget: "_self" | "_blank";
  channels: ContentChannel[];
  visibleToRoles: string[] | null;
  sortOrder: number;
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
}

/** 公告创建/更新入参（Action 层已 zod 校验 + sanitize） */
export interface AnnouncementWriteInput {
  title: string;
  contentType: "alert" | "rich";
  content: string;
  alertVariant: "info" | "warning" | "error" | "success" | null;
  isPinned: boolean;
  channels: ContentChannel[];
  visibleToRoles: string[] | null;
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
}
