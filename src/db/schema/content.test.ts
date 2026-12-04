/**
 * 内容运营 Schema 表结构契约（src/db/schema/content.ts）
 *
 * 用户故事：作为内容运营，我需要运营位 / Banner / 公告三张表在 DB 层就固定
 * 「渠道 + 启停 + 时间窗 + 角色可见性」这组消费语义（DAL 谓词的来源列），
 * 并为「取展示中内容」的热路径建立索引，使查询不依赖应用层过滤。
 *
 * 断言方式：drizzle `getTableConfig` 读取 DDL 形状——它会实例化列外键回调
 * 与额外配置回调（索引），因此断言的是真实约束与索引，而非「导出存在」。
 */
import { describe, it, expect } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { announcements, banners, placements } from "./content";
import type { Announcement, Banner, NewAnnouncement, NewBanner, NewPlacement, Placement } from "./content";
import { users } from "./users";

/** 表配置（DDL 形状；索引与外键回调在此实例化） */
const placementsConfig = getTableConfig(placements);
const bannersConfig = getTableConfig(banners);
const announcementsConfig = getTableConfig(announcements);

describe("运营位表 placements (src/db/schema/content.ts)", () => {
  it("表名与物理列集合固定", () => {
    expect(placementsConfig.name).toBe("placements");
    expect(placementsConfig.columns.map((column) => column.name).toSorted()).toEqual(
      [
        "id",
        "code",
        "name",
        "description",
        "channel",
        "width",
        "height",
        "media_modes",
        "is_active",
        "sort_order",
        "created_at",
        "updated_at",
      ].toSorted(),
    );
  });

  it("code 建唯一索引（公开 API 按 code 查询，重复即歧义）", () => {
    const codeIndex = placementsConfig.indexes.find((entry) =>
      entry.config.columns.some((column) => "name" in column && column.name === "code"),
    );
    expect(codeIndex).toBeDefined();
    expect(codeIndex?.config.unique).toBe(true);
    expect(codeIndex?.config.name).toBe("placements_code_idx");
  });

  it("消费谓词列非空：channel 枚举 web/api、is_active 默认 true", () => {
    expect(placements.channel.notNull).toBe(true);
    expect(placements.channel.enumValues).toEqual(["web", "api"]);
    expect(placements.isActive.notNull).toBe(true);
    expect(placements.isActive.default).toBe(true);
  });

  it("媒体模式默认 image（image 位禁配动态媒体的 schema 默认）", () => {
    expect(placements.mediaModes.notNull).toBe(true);
    expect(placements.mediaModes.default).toBe("image");
    expect(placements.mediaModes.enumValues).toEqual(["image", "image_video"]);
  });

  it("尺寸与排序为非空整数，说明可空，时间戳自动填充", () => {
    expect(placements.width.notNull).toBe(true);
    expect(placements.height.notNull).toBe(true);
    expect(placements.sortOrder.notNull).toBe(true);
    expect(placements.sortOrder.default).toBe(0);
    expect(placements.description.notNull).toBe(false);
    expect(placements.createdAt.hasDefault).toBe(true);
    expect(placements.updatedAt.hasDefault).toBe(true);
  });

  it("id 为主键、code/name 非空文本", () => {
    expect(placements.id.primary).toBe(true);
    expect(placements.code.notNull).toBe(true);
    expect(placements.name.notNull).toBe(true);
  });

  it("类型导出可被引用", () => {
    const row = null as unknown as Placement;
    const insert = null as unknown as NewPlacement;
    expect(row).toBeNull();
    expect(insert).toBeNull();
  });
});

describe("Banner 投放表 banners (src/db/schema/content.ts)", () => {
  it("表名与物理列集合固定", () => {
    expect(bannersConfig.name).toBe("banners");
    expect(bannersConfig.columns.map((column) => column.name).toSorted()).toEqual(
      [
        "id",
        "title",
        "placement_id",
        "image_url",
        "media_url",
        "media_type",
        "link_type",
        "link_value",
        "link_target",
        "channels",
        "visible_to_roles",
        "sort_order",
        "is_active",
        "starts_at",
        "ends_at",
        "created_by",
        "created_at",
        "updated_at",
      ].toSorted(),
    );
  });

  it("运营位外键指向 placements.id，创建人外键指向 users.id 且注销置空", () => {
    const placementFk = bannersConfig.foreignKeys.find((entry) =>
      entry.reference().columns.some((column) => column.name === "placement_id"),
    );
    expect(placementFk).toBeDefined();
    expect(placementFk?.reference().foreignTable).toBe(placements);
    expect(placementFk?.reference().foreignColumns.map((column) => column.name)).toEqual(["id"]);

    const creatorFk = bannersConfig.foreignKeys.find((entry) =>
      entry.reference().columns.some((column) => column.name === "created_by"),
    );
    expect(creatorFk?.reference().foreignTable).toBe(users);
    expect(creatorFk?.onDelete).toBe("set null");
  });

  it("消费热路径索引覆盖（运营位 + 启停 + 展示窗口）", () => {
    const windowIndex = bannersConfig.indexes.find(
      (entry) => entry.config.name === "banners_placement_active_window_idx",
    );
    expect(windowIndex).toBeDefined();
    expect(windowIndex?.config.unique).toBe(false);
    expect(windowIndex?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual([
      "placement_id",
      "is_active",
      "starts_at",
      "ends_at",
    ]);
  });

  it("消费范围列：channels 默认 web/api，visible_to_roles 可空（null=全部角色）", () => {
    expect(banners.channels.notNull).toBe(true);
    expect(banners.channels.hasDefault).toBe(true);
    expect(banners.channels.default).toEqual(["web", "api"]);
    expect(banners.visibleToRoles.notNull).toBe(false);
  });

  it("双媒体与跳转四型：image_url 必填、mediaUrl 与 linkValue 可空", () => {
    expect(banners.imageUrl.notNull).toBe(true);
    expect(banners.mediaUrl.notNull).toBe(false);
    expect(banners.mediaType.notNull).toBe(false);
    expect(banners.mediaType.enumValues).toEqual(["image", "video"]);
    expect(banners.linkType.notNull).toBe(true);
    expect(banners.linkType.default).toBe("none");
    expect(banners.linkType.enumValues).toEqual(["none", "url", "internal", "announcement"]);
    expect(banners.linkValue.notNull).toBe(false);
    expect(banners.linkTarget.default).toBe("_self");
    expect(banners.linkTarget.enumValues).toEqual(["_self", "_blank"]);
  });

  it("展示窗口开区间列可空（空=不限），启停与排序有默认值", () => {
    expect(banners.startsAt.notNull).toBe(false);
    expect(banners.endsAt.notNull).toBe(false);
    expect(banners.isActive.default).toBe(true);
    expect(banners.sortOrder.default).toBe(0);
    expect(banners.createdAt.hasDefault).toBe(true);
    expect(banners.updatedAt.hasDefault).toBe(true);
  });

  it("类型导出可被引用", () => {
    const row = null as unknown as Banner;
    const insert = null as unknown as NewBanner;
    expect(row).toBeNull();
    expect(insert).toBeNull();
  });
});

describe("公示公告表 announcements (src/db/schema/content.ts)", () => {
  it("表名与物理列集合固定", () => {
    expect(announcementsConfig.name).toBe("announcements");
    expect(announcementsConfig.columns.map((column) => column.name).toSorted()).toEqual(
      [
        "id",
        "title",
        "content_type",
        "content",
        "alert_variant",
        "is_pinned",
        "channels",
        "visible_to_roles",
        "is_active",
        "starts_at",
        "ends_at",
        "created_by",
        "created_at",
        "updated_at",
      ].toSorted(),
    );
  });

  it("公告条热路径索引覆盖（启停 + 置顶 + 创建时间）", () => {
    const pinnedIndex = announcementsConfig.indexes.find(
      (entry) => entry.config.name === "announcements_active_pinned_created_idx",
    );
    expect(pinnedIndex).toBeDefined();
    expect(pinnedIndex?.config.columns.map((column) => ("name" in column ? column.name : ""))).toEqual([
      "is_active",
      "is_pinned",
      "created_at",
    ]);
  });

  it("内容形式双形态：content_type 枚举 alert/rich，content 必填", () => {
    expect(announcements.contentType.notNull).toBe(true);
    expect(announcements.contentType.enumValues).toEqual(["alert", "rich"]);
    expect(announcements.content.notNull).toBe(true);
    expect(announcements.title.notNull).toBe(true);
  });

  it("alert_variant 可空且枚举对齐 shadcn Alert", () => {
    expect(announcements.alertVariant.notNull).toBe(false);
    expect(announcements.alertVariant.enumValues).toEqual(["info", "warning", "error", "success"]);
  });

  it("消费范围与 Banner 同模型：channels 默认 web/api、可见角色可空", () => {
    expect(announcements.channels.notNull).toBe(true);
    expect(announcements.channels.default).toEqual(["web", "api"]);
    expect(announcements.visibleToRoles.notNull).toBe(false);
  });

  it("置顶与启停默认关闭语义、窗口可空、创建人注销置空", () => {
    expect(announcements.isPinned.notNull).toBe(true);
    expect(announcements.isPinned.default).toBe(false);
    expect(announcements.isActive.default).toBe(true);
    expect(announcements.startsAt.notNull).toBe(false);
    expect(announcements.endsAt.notNull).toBe(false);
    const creatorFk = announcementsConfig.foreignKeys.find((entry) =>
      entry.reference().columns.some((column) => column.name === "created_by"),
    );
    expect(creatorFk?.reference().foreignTable).toBe(users);
    expect(creatorFk?.onDelete).toBe("set null");
  });

  it("类型导出可被引用", () => {
    const row = null as unknown as Announcement;
    const insert = null as unknown as NewAnnouncement;
    expect(row).toBeNull();
    expect(insert).toBeNull();
  });
});
