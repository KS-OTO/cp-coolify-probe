/**
 * 公告站内路径单测（展示端单源）。
 *
 * 覆盖：
 * - announcementDetailPath：id 正确拼接为 /announcements/<id>
 */
import { describe, expect, it } from "bun:test";

import { announcementDetailPath } from "./announcement-paths";

describe("announcementDetailPath（公告详情站内路径）", () => {
  it("id 拼接为 /announcements/<id>", () => {
    expect(announcementDetailPath("abc123")).toBe("/announcements/abc123");
    expect(announcementDetailPath("00000000-0000-0000-0000-000000000000")).toBe(
      "/announcements/00000000-0000-0000-0000-000000000000",
    );
  });

  it("空串返回路径前缀（仅作拼接，不做校验）", () => {
    expect(announcementDetailPath("")).toBe("/announcements/");
  });
});
