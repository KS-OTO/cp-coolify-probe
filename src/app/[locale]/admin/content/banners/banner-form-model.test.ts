import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

/**
 * 用户故事：US-02/14/18 —— Banner 表单模型。
 *
 * 作为运营者，我新建/编辑 Banner 时需要一套稳定的表单初始值与转换规则：
 * - 新建时结束时间默认「未来 14 天 00:00」，开始时间默认取当前本地时间作为禁选下限；
 * - 编辑回填时 UTC ISO 时间要转成本地 datetime-local 值（不发生时区漂移）；
 * - 提交时表单值要修剪空白、把空的可选字段归一化为 null/undefined，
 *   并把本地时间转回 ISO；非法/不完整时间输入不得抛 RangeError。
 */

/** 本地 datetime-local 字符串（与实现同构的独立算法，用于行为断言） */
function localInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

describe("banner-form-model", () => {
  it("表单转换 payload 形状正确", async () => {
    const { bannerFormToPayload, EMPTY_BANNER_FORM } = await import("./banner-form-model");
    const payload = bannerFormToPayload({ ...EMPTY_BANNER_FORM, title: " 测试 " });
    expect(payload.title).toBe("测试");
    expect(payload.linkType).toBe("none");
  });

  it("#2 defaultEndsAtValue：未来 14 天 00:00（与 announcement 同源工具）", async () => {
    const { defaultEndsAtValue } = await import("./banner-form-model");
    const value = defaultEndsAtValue();
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
  });

  it("EMPTY_BANNER_FORM：新增默认值（双渠道可见、启用、无跳转、当前页打开）", async () => {
    const { EMPTY_BANNER_FORM } = await import("./banner-form-model");
    expect(EMPTY_BANNER_FORM).toMatchObject({
      title: "",
      placementId: "",
      imageUrl: "",
      mediaUrl: "",
      mediaType: "",
      linkType: "none",
      linkValue: "",
      linkTarget: "_self",
      sortOrder: 0,
      isActive: true,
      startsAt: "",
      endsAt: "",
    });
    expect(EMPTY_BANNER_FORM.scope.channels).toEqual(["web", "api"]);
    expect(EMPTY_BANNER_FORM.scope.visibleToRoles).toBeNull();
  });

  it("defaultEndsAtValue 为「今日 +14 天 00:00」本地值", async () => {
    const { defaultEndsAtValue } = await import("./banner-form-model");
    const d = new Date();
    d.setDate(d.getDate() + 14);
    d.setHours(0, 0, 0, 0);
    expect(defaultEndsAtValue()).toBe(localInput(d));
  });

  it("nowLocalInputValue 输出可作 datetime-local 的分钟精度本地值", async () => {
    const { nowLocalInputValue } = await import("./banner-form-model");
    expect(nowLocalInputValue()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("isoToLocalInputValue：UTC ISO 按本地时区回填（防编辑往返漂移）", async () => {
    const { isoToLocalInputValue } = await import("./banner-form-model");
    const iso = "2026-03-05T00:30:00.000Z";
    expect(isoToLocalInputValue(iso)).toBe(localInput(new Date(iso)));
  });

  it("bannerFormToPayload：修剪文本并把空的可选字段归一化为 null/undefined", async () => {
    const { bannerFormToPayload, EMPTY_BANNER_FORM } = await import("./banner-form-model");
    const payload = bannerFormToPayload(EMPTY_BANNER_FORM);
    expect(payload.title).toBe("");
    expect(payload.imageUrl).toBe("");
    expect(payload.mediaUrl).toBeNull();
    expect(payload.mediaType).toBeNull();
    expect(payload.linkValue).toBeUndefined();
    expect(payload.startsAt).toBeNull();
    expect(payload.endsAt).toBeNull();
    expect(payload.placementId).toBe("");
    expect(payload.sortOrder).toBe(0);
    expect(payload.isActive).toBe(true);
    expect(payload.channels).toEqual(["web", "api"]);
    expect(payload.visibleToRoles).toBeNull();
  });

  it("bannerFormToPayload：保留非空可选值并修剪空白", async () => {
    const { bannerFormToPayload, EMPTY_BANNER_FORM } = await import("./banner-form-model");
    const payload = bannerFormToPayload({
      ...EMPTY_BANNER_FORM,
      title: "  春季活动  ",
      placementId: "p1",
      imageUrl: " https://cdn.example.com/a.png ",
      mediaUrl: "  https://cdn.example.com/a.mp4  ",
      mediaType: "video",
      linkType: "url",
      linkValue: "  https://example.com/landing  ",
      linkTarget: "_blank",
      sortOrder: 7,
      isActive: false,
      scope: { channels: ["api"], visibleToRoles: ["admin"] },
    });
    expect(payload.title).toBe("春季活动");
    expect(payload.imageUrl).toBe("https://cdn.example.com/a.png");
    expect(payload.mediaUrl).toBe("https://cdn.example.com/a.mp4");
    expect(payload.mediaType).toBe("video");
    expect(payload.linkType).toBe("url");
    expect(payload.linkValue).toBe("https://example.com/landing");
    expect(payload.linkTarget).toBe("_blank");
    expect(payload.sortOrder).toBe(7);
    expect(payload.isActive).toBe(false);
    expect(payload.channels).toEqual(["api"]);
    expect(payload.visibleToRoles).toEqual(["admin"]);
  });

  it("bannerFormToPayload：本地时间窗转 ISO，非法输入转 null（不抛 RangeError）", async () => {
    const { bannerFormToPayload, EMPTY_BANNER_FORM } = await import("./banner-form-model");
    const startsAt = "2026-03-05T08:30";
    const endsAt = "2026-04-05T08:30";
    const payload = bannerFormToPayload({ ...EMPTY_BANNER_FORM, startsAt, endsAt });
    expect(payload.startsAt).toBe(new Date(startsAt).toISOString());
    expect(payload.endsAt).toBe(new Date(endsAt).toISOString());

    const broken = bannerFormToPayload({
      ...EMPTY_BANNER_FORM,
      startsAt: "not-a-date",
      endsAt: "2026-13-45T99:99",
    });
    expect(broken.startsAt).toBeNull();
    expect(broken.endsAt).toBeNull();
  });

  it("bannerItemToForm：列表行回填表单（null 字段归一化为空串）", async () => {
    const { bannerItemToForm } = await import("./banner-form-model");
    const form = bannerItemToForm({
      title: "春节轮播",
      placementId: "p1",
      imageUrl: "https://cdn.example.com/a.png",
      mediaUrl: null,
      mediaType: null,
      linkType: "none",
      linkValue: null,
      linkTarget: "_self",
      sortOrder: 3,
      isActive: false,
      startsAt: null,
      endsAt: null,
      channels: ["web"],
      visibleToRoles: null,
    });
    expect(form).toMatchObject({
      title: "春节轮播",
      placementId: "p1",
      imageUrl: "https://cdn.example.com/a.png",
      mediaUrl: "",
      mediaType: "",
      linkType: "none",
      linkValue: "",
      linkTarget: "_self",
      sortOrder: 3,
      isActive: false,
      startsAt: "",
      endsAt: "",
    });
    expect(form.scope).toEqual({ channels: ["web"], visibleToRoles: null });
  });

  it("bannerItemToForm：UTC ISO 时间窗回填为本地 datetime-local 值", async () => {
    const { bannerItemToForm } = await import("./banner-form-model");
    const startsAt = "2026-03-05T00:30:00.000Z";
    const endsAt = "2026-03-20T16:45:00.000Z";
    const form = bannerItemToForm({
      title: "活动",
      placementId: "p1",
      imageUrl: "https://cdn.example.com/a.png",
      mediaUrl: "https://cdn.example.com/a.mp4",
      mediaType: "video",
      linkType: "announcement",
      linkValue: "ann_1",
      linkTarget: "_blank",
      sortOrder: 0,
      isActive: true,
      startsAt,
      endsAt,
      channels: ["web", "api"],
      visibleToRoles: ["admin", "user"],
    });
    expect(form.startsAt).toBe(localInput(new Date(startsAt)));
    expect(form.endsAt).toBe(localInput(new Date(endsAt)));
    expect(form.mediaUrl).toBe("https://cdn.example.com/a.mp4");
    expect(form.mediaType).toBe("video");
    expect(form.linkValue).toBe("ann_1");
    expect(form.linkTarget).toBe("_blank");
    expect(form.scope.visibleToRoles).toEqual(["admin", "user"]);
  });
});
