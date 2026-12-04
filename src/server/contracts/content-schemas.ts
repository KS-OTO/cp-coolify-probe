/**
 * content 域 Schema 定义（W13-c 拆分：content.ts 超 500 行约束；W4 examples/id 随定义走）。
 *
 * 全部 schema 供 content.ts contract 引用；沿用原 import 依赖。
 */

/**
 * Content oRPC Contract（需求文档 §4.3）。
 *
 * contract-first：先定义类型契约，procedure 实现后置（src/server/procedures/content.ts）。
 *
 * - 公开端点（无认证 + authMiddleware 匿名 IP 限流）：仅输出 channel=api 且
 *   全部角色可见的展示中数据，DTO 不含内部字段
 * - Admin 端点（requirePermission("content.manage")）：更新统一 PATCH
 *   （审计 deriveOperationType PATCH→UPDATE）
 * - 输入 Schema 复用 src/schemas/content.ts（与 Server Actions 同源，防漂移）
 */
import { z } from "zod";

import {
  alertVariantValues,
  announcementContentTypeValues,
  bannerLinkTargetValues,
  bannerLinkTypeValues,
  channelValues,
  mediaModeValues,
  mediaTypeValues,
} from "@/schemas/content";

/** 消费渠道（单源 src/schemas/content.ts——OCR medium：防漂移） */
export const contentChannelSchema = z.enum(channelValues);

/** 媒体模式（运营位） */
export const mediaModeSchema = z.enum(mediaModeValues);

/** Banner 跳转四型 */
export const bannerLinkTypeSchema = z.enum(bannerLinkTypeValues);

/** 派生展示状态 */
export const displayStatusSchema = z.enum(["inactive", "upcoming", "active", "expired"]);

/** 公开 Banner 输出（脱敏 + 运营位尺寸规格，供 APP 端布局） */
export const bannerPublicOutputSchema = z
  .object({
    id: z.string().describe("主键 ID（Banner ID）"),
    title: z.string().describe("标题"),
    imageUrl: z.string().describe("静态图 https 地址"),
    mediaUrl: z.string().nullable().describe("动态图/视频地址"),
    mediaType: z.enum(mediaTypeValues).nullable().describe("动态媒体类型"),
    linkType: bannerLinkTypeSchema.describe("跳转类型"),
    linkValue: z.string().nullable().describe("跳转值"),
    linkTarget: z.enum(bannerLinkTargetValues).describe("打开方式（url 生效）"),
    placement: z
      .object({
        code: z.string().describe("运营位编码"),
        width: z.number().describe("建议宽度"),
        height: z.number().describe("建议高度"),
        mediaModes: mediaModeSchema.describe("媒体模式"),
      })
      .describe("运营位规格"),
  })
  .meta({
    id: "BannerItem",
    examples: [
      {
        id: "bN7kQrT2wY9pX5mZ8aC3d",
        title: "春节活动 Banner",
        imageUrl: "https://cdn.example.com/contents/banners/bN7kQrT2wY9pX5mZ8aC3d.png",
        mediaUrl: null,
        mediaType: null,
        linkType: "url",
        linkValue: "https://example.com/promo/spring-festival",
        linkTarget: "_blank",
        placement: {
          code: "app-home-top",
          width: 1080,
          height: 360,
          mediaModes: "image",
        },
      },
    ],
  });

/** 管理端 Banner 输出（含消费范围与派生状态） */
export const bannerAdminOutputSchema = bannerPublicOutputSchema
  .extend({
    placementId: z.string().describe("运营位 ID"),
    channels: z.array(contentChannelSchema).describe("可消费渠道"),
    visibleToRoles: z.array(z.string()).nullable().describe("可见角色名数组（null=全部）"),
    sortOrder: z.number().describe("排序权重"),
    isActive: z.boolean().describe("启停状态"),
    startsAt: z.string().nullable().describe("展示窗口开始"),
    endsAt: z.string().nullable().describe("展示窗口结束"),
    status: displayStatusSchema.describe("派生展示状态"),
    createdAt: z.string().describe("创建时间"),
  })
  .meta({
    id: "BannerAdmin",
    examples: [
      {
        id: "bN7kQrT2wY9pX5mZ8aC3d",
        title: "春节活动 Banner",
        imageUrl: "https://cdn.example.com/contents/banners/bN7kQrT2wY9pX5mZ8aC3d.png",
        mediaUrl: null,
        mediaType: null,
        linkType: "url",
        linkValue: "https://example.com/promo/spring-festival",
        linkTarget: "_blank",
        placement: {
          code: "app-home-top",
          width: 1080,
          height: 360,
          mediaModes: "image",
        },
        placementId: "aB3xY9kQ7mW2rT8vZ5nC1",
        channels: ["web", "api"],
        visibleToRoles: null,
        sortOrder: 10,
        isActive: true,
        startsAt: "2026-01-01T00:00:00Z",
        endsAt: "2026-02-28T23:59:59Z",
        status: "active",
        createdAt: "2026-01-15T08:30:00Z",
      },
    ],
  });

/** 公开公告列表项（不含正文） */
export const announcementPublicListItemSchema = z
  .object({
    id: z.string().describe("公告 ID"),
    title: z.string().describe("标题"),
    contentType: z.enum(announcementContentTypeValues).describe("内容形式"),
    alertVariant: z.enum(alertVariantValues).nullable().describe("告警样式变体"),
    isPinned: z.boolean().describe("置顶"),
    createdAt: z.string().describe("创建时间"),
  })
  .meta({
    id: "AnnouncementItem",
    examples: [
      {
        id: "zX5cV8bN2mQ7wK9pR4tY6",
        title: "春节放假安排公告",
        contentType: "alert",
        alertVariant: "info",
        isPinned: true,
        createdAt: "2026-01-15T08:30:00Z",
      },
    ],
  });

/** 公开公告详情（rich 正文为服务端净化 HTML） */
export const announcementPublicDetailSchema = announcementPublicListItemSchema
  .extend({
    content: z.string().describe("正文（rich 为净化 HTML）"),
  })
  .meta({
    id: "AnnouncementDetail",
    examples: [
      {
        id: "zX5cV8bN2mQ7wK9pR4tY6",
        title: "春节放假安排公告",
        contentType: "alert",
        alertVariant: "info",
        isPinned: true,
        createdAt: "2026-01-15T08:30:00Z",
        content: "2026 年春节放假安排：1 月 26 日至 2 月 1 日放假调休，共 7 天。",
      },
    ],
  });

/** 管理端公告列表项（不含正文，红蓝对抗 P2 修缮） */
export const announcementAdminListItemSchema = announcementPublicListItemSchema
  .extend({
    channels: z.array(contentChannelSchema).describe("可消费渠道"),
    visibleToRoles: z.array(z.string()).nullable().describe("可见角色名数组（null=全部）"),
    isActive: z.boolean().describe("启停状态"),
    startsAt: z.string().nullable().describe("展示窗口开始"),
    endsAt: z.string().nullable().describe("展示窗口结束"),
    status: displayStatusSchema.describe("派生展示状态"),
  })
  .meta({
    id: "AnnouncementAdminItem",
    examples: [
      {
        id: "zX5cV8bN2mQ7wK9pR4tY6",
        title: "春节放假安排公告",
        contentType: "alert",
        alertVariant: "info",
        isPinned: true,
        createdAt: "2026-01-15T08:30:00Z",
        channels: ["web", "api"],
        visibleToRoles: null,
        isActive: true,
        startsAt: "2026-01-20T00:00:00Z",
        endsAt: "2026-02-10T23:59:59Z",
        status: "active",
      },
    ],
  });

/** 管理端公告详情（含正文） */
export const announcementAdminOutputSchema = announcementAdminListItemSchema
  .extend({
    content: z.string().describe("正文（rich 为净化 HTML）"),
  })
  .meta({
    id: "AnnouncementAdminDetail",
    examples: [
      {
        id: "zX5cV8bN2mQ7wK9pR4tY6",
        title: "春节放假安排公告",
        contentType: "rich",
        alertVariant: null,
        isPinned: true,
        createdAt: "2026-01-15T08:30:00Z",
        channels: ["web", "api"],
        visibleToRoles: null,
        isActive: true,
        startsAt: "2026-01-20T00:00:00Z",
        endsAt: "2026-02-10T23:59:59Z",
        status: "active",
        content: "<p>2026 年春节放假安排：1 月 26 日至 2 月 1 日放假调休，共 7 天。</p>",
      },
    ],
  });

/** 运营位输出（Admin 只读 + 下拉） */
export const placementOutputSchema = z
  .object({
    id: z.string().describe("运营位 ID"),
    code: z.string().describe("运营位编码"),
    name: z.string().describe("展示名（字典 key）"),
    description: z.string().nullable().describe("说明"),
    channel: contentChannelSchema.describe("所属渠道"),
    width: z.number().describe("建议宽度"),
    height: z.number().describe("建议高度"),
    mediaModes: mediaModeSchema.describe("媒体模式"),
    isActive: z.boolean().describe("启用状态"),
    sortOrder: z.number().describe("展示顺序"),
  })
  .meta({
    id: "ContentPlacement",
    examples: [
      {
        id: "qW3eR5tY7uI9oP1aS2dF4",
        code: "app-home-top",
        name: "APP 首页顶部 Banner 位",
        description: "APP 首页顶部通栏运营位，建议尺寸 1080×360。",
        channel: "api",
        width: 1080,
        height: 360,
        mediaModes: "image",
        isActive: true,
        sortOrder: 1,
      },
    ],
  });
