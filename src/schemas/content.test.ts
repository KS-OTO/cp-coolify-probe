/**
 * 内容运营输入 Schema 测试（S1 接缝）。
 *
 * 用户故事：US-02（新建 Banner 校验）、US-07（公告双形态）、US-18（跳转四型）。
 *
 * 覆盖：
 * - S1-06 BannerInputSchema（https 白名单、跳转条件必填、媒体联动、时间窗、消费范围）
 * - S1-07 AnnouncementInputSchema（alert/rich 形态约束）
 */
import { describe, expect, it } from "bun:test";

import { AnnouncementInputSchema, BannerInputSchema, ContentQuerySchema } from "./content";

/** 合法 Banner 基线入参 */
const validBanner = {
  title: "春季大促",
  placementId: "pl_web_home_top",
  imageUrl: "https://cdn.example.com/banner.png",
  linkType: "none",
  channels: ["web"],
};

describe("BannerInputSchema（S1-06）", () => {
  it("合法入参通过", () => {
    const result = BannerInputSchema.safeParse(validBanner);
    expect(result.success).toBe(true);
  });

  it("标题必填且 ≤100", () => {
    expect(BannerInputSchema.safeParse({ ...validBanner, title: "" }).success).toBe(false);
    expect(BannerInputSchema.safeParse({ ...validBanner, title: "x".repeat(101) }).success).toBe(false);
  });

  it("图片 URL 仅 https（拒绝 http/javascript:/data:）", () => {
    expect(BannerInputSchema.safeParse({ ...validBanner, imageUrl: "http://cdn.example.com/a.png" }).success).toBe(
      false,
    );
    expect(BannerInputSchema.safeParse({ ...validBanner, imageUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(BannerInputSchema.safeParse({ ...validBanner, imageUrl: "data:image/png;base64,xx" }).success).toBe(false);
  });

  it("link_type=url 时 link_value 必填且为 https", () => {
    expect(
      BannerInputSchema.safeParse({
        ...validBanner,
        linkType: "url",
        linkValue: "https://example.com/promo",
      }).success,
    ).toBe(true);
    expect(BannerInputSchema.safeParse({ ...validBanner, linkType: "url", linkValue: "http://x.com" }).success).toBe(
      false,
    );
    expect(BannerInputSchema.safeParse({ ...validBanner, linkType: "url" }).success).toBe(false);
  });

  it("link_type=internal 时以 / 开头且拒绝 // 与反斜杠", () => {
    expect(
      BannerInputSchema.safeParse({ ...validBanner, linkType: "internal", linkValue: "/announcements" }).success,
    ).toBe(true);
    expect(BannerInputSchema.safeParse({ ...validBanner, linkType: "internal", linkValue: "//evil.com" }).success).toBe(
      false,
    );
    expect(BannerInputSchema.safeParse({ ...validBanner, linkType: "internal", linkValue: "/a\\b" }).success).toBe(
      false,
    );
    expect(
      BannerInputSchema.safeParse({ ...validBanner, linkType: "internal", linkValue: "announcements" }).success,
    ).toBe(false);
  });

  it("link_type=announcement 时 link_value 为 NanoID 形状", () => {
    expect(
      BannerInputSchema.safeParse({
        ...validBanner,
        linkType: "announcement",
        linkValue: "0123456789ABCDEFGHIJK",
      }).success,
    ).toBe(true);
    expect(BannerInputSchema.safeParse({ ...validBanner, linkType: "announcement", linkValue: "short" }).success).toBe(
      false,
    );
  });

  it("link_type=none 时不允许 link_value", () => {
    expect(BannerInputSchema.safeParse({ ...validBanner, linkValue: "https://example.com" }).success).toBe(false);
  });

  it("media_url 与 media_type 同存同空", () => {
    expect(
      BannerInputSchema.safeParse({
        ...validBanner,
        mediaUrl: "https://cdn.example.com/b.mp4",
      }).success,
    ).toBe(false);
    expect(
      BannerInputSchema.safeParse({
        ...validBanner,
        mediaUrl: "https://cdn.example.com/b.mp4",
        mediaType: "video",
      }).success,
    ).toBe(true);
    expect(BannerInputSchema.safeParse({ ...validBanner, mediaType: "video" }).success).toBe(false);
  });

  it("时间窗倒置拒绝（ends_at ≤ starts_at）", () => {
    expect(
      BannerInputSchema.safeParse({
        ...validBanner,
        startsAt: "2026-08-12T00:00:00.000Z",
        endsAt: "2026-08-11T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("channels 空数组拒绝；visibleToRoles 空数组拒绝且去重", () => {
    expect(BannerInputSchema.safeParse({ ...validBanner, channels: [] }).success).toBe(false);
    expect(BannerInputSchema.safeParse({ ...validBanner, visibleToRoles: [] }).success).toBe(false);
    const result = BannerInputSchema.safeParse({
      ...validBanner,
      visibleToRoles: ["admin", "admin", "user"],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.visibleToRoles).toEqual(["admin", "user"]);
    }
  });

  it("visibleToRoles=null 表示不限制", () => {
    const result = BannerInputSchema.safeParse({ ...validBanner, visibleToRoles: null });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.visibleToRoles).toBeNull();
    }
  });

  it("channels 重复值去重（OCR low）", () => {
    const result = BannerInputSchema.safeParse({
      ...validBanner,
      channels: ["web", "web", "api"],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.channels).toEqual(["web", "api"]);
    }
  });

  it("sort_order 越界拒绝", () => {
    expect(BannerInputSchema.safeParse({ ...validBanner, sortOrder: -1 }).success).toBe(false);
    expect(BannerInputSchema.safeParse({ ...validBanner, sortOrder: 10000 }).success).toBe(false);
  });
});

describe("AnnouncementInputSchema（S1-07）", () => {
  it("alert 公告：content ≤500 且 alertVariant 必填", () => {
    const base = {
      title: "系统维护通知",
      contentType: "alert",
      content: "今晚 22:00 维护",
      alertVariant: "warning",
    };
    expect(AnnouncementInputSchema.safeParse(base).success).toBe(true);
    expect(AnnouncementInputSchema.safeParse({ ...base, alertVariant: undefined }).success).toBe(false);
    expect(AnnouncementInputSchema.safeParse({ ...base, content: "x".repeat(501) }).success).toBe(false);
  });

  it("rich 公告：alertVariant 必须为空；content ≤50000", () => {
    const base = {
      title: "v2.1 版本说明",
      contentType: "rich",
      content: "<p>更新内容</p>",
    };
    expect(AnnouncementInputSchema.safeParse(base).success).toBe(true);
    expect(AnnouncementInputSchema.safeParse({ ...base, alertVariant: "info" }).success).toBe(false);
    expect(AnnouncementInputSchema.safeParse({ ...base, content: "x".repeat(50001) }).success).toBe(false);
  });

  it("标题必填、时间窗倒置拒绝", () => {
    expect(
      AnnouncementInputSchema.safeParse({
        title: "",
        contentType: "alert",
        content: "x",
        alertVariant: "info",
      }).success,
    ).toBe(false);
    expect(
      AnnouncementInputSchema.safeParse({
        title: "t",
        contentType: "alert",
        content: "x",
        alertVariant: "info",
        startsAt: "2026-08-12T00:00:00.000Z",
        endsAt: "2026-08-11T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

describe("ContentQuerySchema（分页/筛选）", () => {
  it("默认分页与状态；pageSize ≤100；非法状态拒绝", () => {
    const result = ContentQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.page).toBe(1);
      expect(result.data.pageSize).toBe(20);
      expect(result.data.status).toBe("all");
    }
    expect(ContentQuerySchema.safeParse({ pageSize: 101 }).success).toBe(false);
    expect(ContentQuerySchema.safeParse({ status: "unknown" }).success).toBe(false);
  });
});
