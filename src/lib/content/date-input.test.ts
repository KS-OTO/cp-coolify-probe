/**
 * date-input 公共工具测试（#2 体验审查：时间预设/禁选过去/编辑回填）。
 */
import { describe, expect, it } from "bun:test";

import { defaultEndsAtValue, isoToLocalInputValue, nowLocalInputValue } from "./date-input";

describe("date-input（#2 时间预设）", () => {
  it("defaultEndsAtValue：未来 14 天且为 00:00", () => {
    const value = defaultEndsAtValue();
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
    const d = new Date(value);
    const now = new Date();
    const diffDays = Math.round((d.getTime() - now.getTime()) / 86400000);
    expect(diffDays).toBeGreaterThanOrEqual(13);
    expect(diffDays).toBeLessThanOrEqual(15);
  });

  it("nowLocalInputValue：当前本地时间格式", () => {
    expect(nowLocalInputValue()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("isoToLocalInputValue：UTC ISO 转本地 datetime-local 值（往返同刻）", () => {
    const value = isoToLocalInputValue("2026-08-01T08:00:00.000Z");
    expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(new Date(value).toISOString()).toBe("2026-08-01T08:00:00.000Z");
  });
});
