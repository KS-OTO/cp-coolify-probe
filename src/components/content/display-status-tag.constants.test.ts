/**
 * display-status-tag.constants 测试（状态枚举/语义色/默认文案映射）。
 */
import { describe, expect, it } from "bun:test";

import { DISPLAY_STATUS_LABEL, STATUS_CLASS, type DisplayStatus } from "./display-status-tag.constants";

describe("display-status-tag.constants", () => {
  it("四态均有默认文案与语义色", () => {
    const statuses: DisplayStatus[] = ["active", "upcoming", "expired", "inactive"];
    for (const status of statuses) {
      expect(DISPLAY_STATUS_LABEL[status]).toBeTruthy();
      expect(STATUS_CLASS[status]).toContain("bg-");
    }
  });

  it("默认文案与业务口径一致", () => {
    expect(DISPLAY_STATUS_LABEL.active).toBe("展示中");
    expect(DISPLAY_STATUS_LABEL.inactive).toBe("已停用");
  });
});
