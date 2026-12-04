/**
 * announcement-form.helpers 测试（表单状态/转换纯函数）。
 */
import { describe, expect, it } from "bun:test";

import {
  EMPTY_ANNOUNCEMENT_FORM,
  announcementFormToPayload,
  announcementItemToForm,
} from "./announcement-form.helpers";

describe("announcement-form.helpers", () => {
  it("默认表单为 alert 形态且渠道双选", () => {
    expect(EMPTY_ANNOUNCEMENT_FORM.contentType).toBe("alert");
    expect(EMPTY_ANNOUNCEMENT_FORM.scope.channels).toEqual(["web", "api"]);
    expect(EMPTY_ANNOUNCEMENT_FORM.scope.visibleToRoles).toBeNull();
  });

  it("表单 → payload：trim 标题、alert 变体回退 info、空时间窗为 null", () => {
    const payload = announcementFormToPayload({
      ...EMPTY_ANNOUNCEMENT_FORM,
      title: "  标题  ",
      alertVariant: "",
    });
    expect(payload.title).toBe("标题");
    expect(payload.alertVariant).toBe("info");
    expect(payload.startsAt).toBeNull();
    expect(payload.endsAt).toBeNull();
  });

  it("列表行 → 表单：回填 scope 与本地时间值", () => {
    const form = announcementItemToForm({
      id: "a1",
      title: "公告",
      contentType: "rich",
      content: "<p>hi</p>",
      alertVariant: null,
      isPinned: true,
      channels: ["web"],
      visibleToRoles: ["admin"],
      isActive: true,
      startsAt: "2026-08-01T08:00:00.000Z",
      endsAt: null,
      status: "active",
      createdAt: "2026-07-01T00:00:00.000Z",
    });
    expect(form.contentType).toBe("rich");
    expect(form.scope.channels).toEqual(["web"]);
    expect(form.scope.visibleToRoles).toEqual(["admin"]);
    expect(form.startsAt).toContain("T");
  });
});

describe("#2 时间预设（date-input 公共工具）", () => {
  it("defaultEndsAtValue：未来 14 天且为 00:00", () => {
    const { defaultEndsAtValue } = require("@/lib/content/date-input");
    const value = defaultEndsAtValue();
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
    const d = new Date(value);
    const now = new Date();
    const diffDays = Math.round((d.getTime() - now.getTime()) / 86400000);
    expect(diffDays).toBeGreaterThanOrEqual(13);
    expect(diffDays).toBeLessThanOrEqual(15);
  });

  it("nowLocalInputValue：当前本地时间格式", () => {
    const { nowLocalInputValue } = require("@/lib/content/date-input");
    expect(nowLocalInputValue()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("isoToLocalInputValue：UTC ISO 转本地 datetime-local 值", () => {
    const { isoToLocalInputValue } = require("@/lib/content/date-input");
    const value = isoToLocalInputValue("2026-08-01T08:00:00.000Z");
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    // 往返一致：本地值 → Date → ISO 与原时间同刻
    expect(new Date(value).toISOString()).toBe("2026-08-01T08:00:00.000Z");
  });
});
