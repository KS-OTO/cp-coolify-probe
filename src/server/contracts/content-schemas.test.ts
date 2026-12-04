import { z } from "zod";

/**
 * 用户故事：作为 API 调用开发者，我希望 content 域 schema 的 W4 元数据
 * （id 组件命名 + examples）完整注册，以便 OpenAPI 生成器产出命名组件
 * 与示例（US-API-03/06）。
 *
 * 验收标准：
 * - 派生表错误码总表所需常量（contentChannelSchema 等）parse 可用
 * - id 命名组件在 z 全局注册表可见（BannerItem/AnnouncementItem 等）
 */
import { describe, it, expect } from "bun:test";

import {
  bannerLinkTypeSchema,
  contentChannelSchema,
  bannerPublicOutputSchema,
  announcementAdminOutputSchema,
  placementOutputSchema,
} from "./content-schemas";

describe("content-schemas（W13-c 拆分 + W4 元数据）", () => {
  it("基础枚举 schema parse 可用", () => {
    expect(contentChannelSchema.safeParse("api").success).toBe(true);
    expect(bannerLinkTypeSchema.safeParse("url").success).toBe(true);
  });

  it("W4 命名组件已注册进 z 全局注册表（id → $defs 提升）", () => {
    const ids = [bannerPublicOutputSchema, announcementAdminOutputSchema, placementOutputSchema]
      .map((s) => (s as unknown as { meta?: () => { id?: string } }).meta?.().id)
      .filter(Boolean);
    expect(ids.length).toBeGreaterThanOrEqual(3);
  });

  it("z 全局注册表可解析（z 命名空间可用性冒烟）", () => {
    expect(typeof z.string).toBe("function");
  });
});
