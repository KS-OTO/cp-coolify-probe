import { describe, expect, it } from "bun:test";

import { toIsoTimestamp } from "./timestamp";

describe("toIsoTimestamp", () => {
  it("Date → ISO 8601", () => {
    expect(toIsoTimestamp(new Date("2026-11-20T08:00:00Z"))).toBe("2026-11-20T08:00:00.000Z");
  });

  it("PG 简单协议文本（空格分隔 + 时区偏移）→ ISO 8601", () => {
    expect(toIsoTimestamp("2026-11-09 13:44:57.690944+08")).toBe("2026-11-09T05:44:57.690Z");
  });

  it("ISO 串原样规范化", () => {
    expect(toIsoTimestamp("2026-11-01T00:00:00Z")).toBe("2026-11-01T00:00:00.000Z");
  });

  it("空值与不可解析返回 null", () => {
    expect(toIsoTimestamp(null)).toBeNull();
    expect(toIsoTimestamp(undefined)).toBeNull();
    expect(toIsoTimestamp("not-a-date")).toBeNull();
  });
});
