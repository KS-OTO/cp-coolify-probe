import { describe, expect, it } from "bun:test";

import { formatGatewayUsageDate, isValidTimeZone } from "./gateway-time";

describe("gateway usage date", () => {
  it("按配置时区取自然日（跨 0 点切换）", () => {
    const instant = new Date("2026-12-03T16:30:00.000Z");
    expect(formatGatewayUsageDate(instant, "UTC")).toBe("2026-12-03");
    expect(formatGatewayUsageDate(instant, "Asia/Shanghai")).toBe("2026-12-04");
    expect(formatGatewayUsageDate(instant, "America/New_York")).toBe("2026-12-03");
  });

  it("非法时区回退 UTC", () => {
    const instant = new Date("2026-12-03T23:30:00.000Z");
    expect(formatGatewayUsageDate(instant, "Mars/Olympus")).toBe("2026-12-03");
  });

  it("校验 IANA 时区合法性", () => {
    expect(isValidTimeZone("Asia/Hong_Kong")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});
