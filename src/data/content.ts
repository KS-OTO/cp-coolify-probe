/**
 * 内容运营数据访问层聚合入口（按表拆分，防单文件超限）。
 *
 * - content-types.ts：DTO 与共享类型
 * - content-placements.ts：运营位
 * - content-banners.ts：Banner
 * - content-announcements.ts：公示公告
 *
 * 需求文档：docs/requirements/banner-announcement-management.md
 */
export type * from "@/data/content-types";
export * from "@/data/content-placements";
export * from "@/data/content-banners";
export * from "@/data/content-announcements";
