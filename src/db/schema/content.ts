/**
 * 内容运营 Schema（placements / banners / announcements）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md（v1.0.0）
 *
 * - placements：运营位（尺寸与媒体规格，渠道与启停进入消费谓词）
 * - banners：Banner 投放（关联运营位，双媒体 + 跳转四型 + 消费范围）
 * - announcements：公示公告（alert/rich 双形态 + 消费范围）
 *
 * 消费范围统一模型（isConsumable）见 src/lib/content/consumption.ts，
 * DAL 查询复用同一谓词；时间一律 UTC 存储。
 */
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import {
  alertVariantValues,
  announcementContentTypeValues,
  bannerLinkTargetValues,
  bannerLinkTypeValues,
  channelValues,
  mediaModeValues,
  mediaTypeValues,
  type AlertVariant,
  type AnnouncementContentType,
  type BannerLinkTarget,
  type BannerLinkType,
  type ContentChannel,
  type MediaMode,
  type MediaType,
} from "@/schemas/content";

import { users } from "./users";

/** 消费渠道（类型别名，值单源 @/schemas/content） */
export type { ContentChannel };
/** 运营位媒体模式 */
export type { MediaMode };
/** Banner 跳转类型 */
export type { BannerLinkType };
/** Banner 跳转打开方式 */
export type { BannerLinkTarget };
/** 动态媒体类型 */
export type { MediaType };
/** 公告内容形式 */
export type { AnnouncementContentType };
/** alert 公告变体 */
export type { AlertVariant };

/**
 * 运营位表（展示位置的尺寸与媒体规格）。
 *
 * - channel 与 is_active 进入消费谓词（停用的运营位内容不可消费）
 * - 预置 seed 三个：web_home_top / app_home_banner / app_center_banner
 */
export const placements = pgTable(
  "placements",
  {
    /** 主键（Nano ID 21 字符） */
    id: text("id").primaryKey(),
    /** 运营位编码（如 web_home_top，API 按 code 查询） */
    code: text("code").notNull(),
    /** 展示名（字典 key：web_home_top 等） */
    name: text("name").notNull(),
    /** 说明（投放场景） */
    description: text("description"),
    /** 所属渠道（进入消费谓词） */
    channel: text("channel", { enum: channelValues }).notNull(),
    /** 建议宽度（像素，管理端提示，不强制校验） */
    width: integer("width").notNull(),
    /** 建议高度（像素，管理端提示，不强制校验） */
    height: integer("height").notNull(),
    /** 媒体模式（image 位禁配动态媒体，schema 联动校验） */
    mediaModes: text("media_modes", { enum: mediaModeValues }).notNull().default("image"),
    /** 启用状态（停用则该位内容不可消费） */
    isActive: boolean("is_active").notNull().default(true),
    /** 展示顺序 */
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("placements_code_idx").on(table.code)],
);

/**
 * Banner 投放表。
 *
 * - placement_id 关联运营位（渠道/尺寸/媒体模式来源，消费谓词 join）
 * - image_url 静态图必填兜底；media_url/media_type 动态媒体可选
 * - channels 与 visible_to_roles 构成消费范围（与公告统一模型）
 */
export const banners = pgTable(
  "banners",
  {
    /** 主键（Nano ID 21 字符） */
    id: text("id").primaryKey(),
    /** Banner 标题（运营标识 + 无障碍 alt） */
    title: text("title").notNull(),
    /** 运营位（决定渠道/尺寸/媒体模式） */
    placementId: text("placement_id")
      .notNull()
      .references(() => placements.id),
    /** 静态图（必填；https only，CSP 一致） */
    imageUrl: text("image_url").notNull(),
    /** 动态图/视频（可选，与 media_type 同存同空） */
    mediaUrl: text("media_url"),
    /** 动态媒体类型（受运营位 media_modes 约束） */
    mediaType: text("media_type", { enum: mediaTypeValues }),
    /** 跳转类型（none/url/internal/announcement） */
    linkType: text("link_type", { enum: bannerLinkTypeValues }).notNull().default("none"),
    /** 跳转值（url→https；internal→站内路径；announcement→公告 ID） */
    linkValue: text("link_value"),
    /** 打开方式（仅 linkType=url 生效） */
    linkTarget: text("link_target", { enum: bannerLinkTargetValues }).notNull().default("_self"),
    /** 可消费渠道（消费范围；约束：所属运营位 channel ∈ channels，action 层校验） */
    channels: jsonb("channels").$type<ContentChannel[]>().notNull().default(["web", "api"]),
    /** 可见角色名数组（去重）；null=全部角色（消费范围） */
    visibleToRoles: jsonb("visible_to_roles").$type<string[] | null>(),
    /** 排序权重（升序，小在前；并列按 created_at 兜底） */
    sortOrder: integer("sort_order").notNull().default(0),
    /** 手动启停 */
    isActive: boolean("is_active").notNull().default(true),
    /** 展示窗口开始（空=不限） */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    /** 展示窗口结束（空=不限；边界==已结束，开区间） */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** 创建人（公开 DTO 不输出） */
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("banners_placement_active_window_idx").on(
      table.placementId,
      table.isActive,
      table.startsAt,
      table.endsAt,
    ),
  ],
);

/**
 * 公示公告表。
 *
 * - content_type=alert：content 为简短描述（≤500），alert_variant 定变体
 * - content_type=rich：content 为服务端 sanitize 后 HTML（Tiptap 产出）
 * - channels 与 visible_to_roles 构成消费范围（与 banner 统一模型）
 */
export const announcements = pgTable(
  "announcements",
  {
    /** 主键（Nano ID 21 字符） */
    id: text("id").primaryKey(),
    /** 公告标题 */
    title: text("title").notNull(),
    /** 内容形式：alert（shadcn Alert 外层）或 rich（富文本） */
    contentType: text("content_type", { enum: announcementContentTypeValues }).notNull(),
    /** 内容（alert→简短描述；rich→sanitize 后 HTML） */
    content: text("content").notNull(),
    /** alert 变体（shadcn Alert variant；content_type=alert 时必填） */
    alertVariant: text("alert_variant", { enum: alertVariantValues }),
    /** 置顶（公告条优先取置顶中最新；列表置顶优先） */
    isPinned: boolean("is_pinned").notNull().default(false),
    /** 可消费渠道（消费范围） */
    channels: jsonb("channels").$type<ContentChannel[]>().notNull().default(["web", "api"]),
    /** 可见角色名数组（去重）；null=全部角色（消费范围） */
    visibleToRoles: jsonb("visible_to_roles").$type<string[] | null>(),
    /** 手动启停 */
    isActive: boolean("is_active").notNull().default(true),
    /** 展示窗口开始（空=不限） */
    startsAt: timestamp("starts_at", { withTimezone: true }),
    /** 展示窗口结束（空=不限；边界==已结束，开区间） */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** 创建人（公开 DTO 不输出） */
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("announcements_active_pinned_created_idx").on(
      table.isActive,
      table.isPinned,
      table.createdAt,
    ),
  ],
);

/** placements 表单行类型 */
export type Placement = typeof placements.$inferSelect;
/** placements 插入行类型 */
export type NewPlacement = typeof placements.$inferInsert;

/** banners 表单行类型 */
export type Banner = typeof banners.$inferSelect;
/** banners 插入行类型 */
export type NewBanner = typeof banners.$inferInsert;

/** announcements 表单行类型 */
export type Announcement = typeof announcements.$inferSelect;
/** announcements 插入行类型 */
export type NewAnnouncement = typeof announcements.$inferInsert;
