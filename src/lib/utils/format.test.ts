/**
 * 格式化工具函数单元测试
 *
 * 用户故事：
 * - 作为国际用户，我希望金额按市场惯例显示（¥ / HK$ / $）并支持隐藏货币符号
 * - 作为数据分析者，我希望日期支持多种预设格式（短/中/长/完整/ISO）及时区
 * - 作为投资者，我希望百分比能精确控制小数位数，紧凑记法大数字更易读
 * - 作为用户，我希望看到"3 小时前"等相对时间，并支持多语言
 */
import { describe, it, expect } from "bun:test";

import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPercent,
  formatCompactNumber,
  formatRelativeTime,
  toBcp47,
  isAppLocale,
} from "./format";

describe("toBcp47", () => {
  it("zh-CN → zh-CN", () => {
    expect(toBcp47("zh-CN")).toBe("zh-CN");
  });

  it("zh-HK → zh-HK", () => {
    expect(toBcp47("zh-HK")).toBe("zh-HK");
  });

  it("en → en-US", () => {
    expect(toBcp47("en")).toBe("en-US");
  });
});

describe("isAppLocale", () => {
  it("zh-CN 为有效 locale", () => {
    expect(isAppLocale("zh-CN")).toBe(true);
  });

  it("zh-HK 为有效 locale", () => {
    expect(isAppLocale("zh-HK")).toBe(true);
  });

  it("en 为有效 locale", () => {
    expect(isAppLocale("en")).toBe(true);
  });

  it("无效 locale 返回 false", () => {
    expect(isAppLocale("ja")).toBe(false);
    expect(isAppLocale("")).toBe(false);
  });
});

describe("formatCurrency", () => {
  it("格式化 CNY 金额", () => {
    const result = formatCurrency(1234.5, "CNY", { locale: "zh-CN" });
    expect(result).toContain("¥");
    expect(result).toContain("1,234.50");
  });

  it("格式化 USD 金额", () => {
    const result = formatCurrency(1234.5, "USD", { locale: "en" });
    expect(result).toContain("$");
    expect(result).toContain("1,234.50");
  });

  it("格式化 HKD 金额", () => {
    const result = formatCurrency(1234.5, "HKD", { locale: "zh-HK" });
    expect(result).toContain("HK$");
  });

  it("默认使用 zh-CN", () => {
    const result = formatCurrency(100, "CNY");
    expect(result).toContain("¥");
    expect(result).toContain("00");
  });

  it("隐藏货币符号", () => {
    const result = formatCurrency(1234.5, "CNY", {
      showSymbol: false,
      locale: "zh-CN",
    });
    expect(result).not.toContain("¥");
    expect(result).toContain("1,234.50");
  });

  it("自定义小数位数", () => {
    const result = formatCurrency(1234.5678, "CNY", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
      locale: "zh-CN",
    });
    expect(result).toContain("1,234.568");
  });

  it("处理字符串数字输入", () => {
    const result = formatCurrency("1234.5", "CNY", { locale: "zh-CN" });
    expect(result).toContain("¥");
    expect(result).toContain("1,234.50");
  });

  it("处理 bigint 输入", () => {
    const result = formatCurrency(BigInt(1000), "CNY", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
      locale: "zh-CN",
    });
    expect(result).toContain("¥");
    expect(result).toContain("1,000");
  });

  it("处理零金额", () => {
    const result = formatCurrency(0, "CNY", { locale: "zh-CN" });
    expect(result).toContain("¥");
    expect(result).toContain("0.00");
  });

  it("不同 locale 下货币符号不同", () => {
    const cnResult = formatCurrency(100, "CNY", { locale: "zh-CN" });
    const enResult = formatCurrency(100, "USD", { locale: "en" });
    // 中文人民币和英文美元符号应不同
    expect(cnResult).not.toBe(enResult);
  });
});

describe("formatDate", () => {
  const testDate = new Date("2026-07-24T10:30:45Z");

  it("ISO 格式输出 toISOString()", () => {
    const result = formatDate(testDate, "iso");
    expect(result).toBe("2026-07-24T10:30:45.000Z");
  });

  it("short 格式包含年月日", () => {
    const result = formatDate(testDate, "short", { locale: "zh-CN" });
    expect(result).toContain("2026");
  });

  it("medium 格式", () => {
    const result = formatDate(testDate, "medium", { locale: "zh-CN" });
    expect(result).toContain("2026");
    expect(result).toContain("7");
  });

  it("long 格式", () => {
    const result = formatDate(testDate, "long", { locale: "zh-CN" });
    expect(result).toContain("2026");
  });

  it("full 格式包含星期", () => {
    const result = formatDate(testDate, "full", { locale: "zh-CN" });
    expect(result.toLowerCase()).toMatch(/周|星期/);
  });

  it("time 格式包含时分秒", () => {
    const result = formatDate(testDate, "time", { locale: "zh-CN" });
    expect(result).toMatch(/\d{2}:\d{2}:\d{2}/);
  });

  it("datetime 格式包含日期和时间", () => {
    const result = formatDate(testDate, "datetime", { locale: "zh-CN" });
    expect(result).toMatch(/\d{2}:\d{2}:\d{2}/);
  });

  it("默认 preset 为 medium", () => {
    const result1 = formatDate(testDate, "medium", { locale: "zh-CN" });
    const result2 = formatDate(testDate, undefined, { locale: "zh-CN" });
    expect(result1).toBe(result2);
  });

  it("支持指定时区", () => {
    const utcResult = formatDate(testDate, "time", {
      locale: "en",
      timeZone: "UTC",
    });
    const nyResult = formatDate(testDate, "time", {
      locale: "en",
      timeZone: "America/New_York",
    });
    expect(utcResult).not.toBe(nyResult);
  });

  it("接受数字时间戳输入", () => {
    const ts = testDate.getTime();
    const result = formatDate(ts, "iso");
    expect(result).toBe("2026-07-24T10:30:45.000Z");
  });

  it("接受 ISO 字符串输入", () => {
    const result = formatDate("2026-07-24T10:30:45Z", "iso");
    expect(result).toContain("2026-07-24T10:30:45");
  });

  it("无效日期抛出 TypeError", () => {
    expect(() => formatDate("invalid", "short")).toThrow(TypeError);
  });
});

describe("formatNumber", () => {
  it("默认格式化（千分位）", () => {
    const result = formatNumber(1234.567, { locale: "en" });
    expect(result).toContain("1,234.567");
  });

  it("zh-CN 千分位", () => {
    const result = formatNumber(1234.567, { locale: "zh-CN" });
    expect(result).toContain("1,234.567");
  });

  it("指定最大小数位", () => {
    const result = formatNumber(1234.567, {
      locale: "zh-CN",
      maximumFractionDigits: 0,
    });
    expect(result).toContain("1,235");
  });

  it("指定最小小数位", () => {
    const result = formatNumber(1234.5, {
      locale: "zh-CN",
      minimumFractionDigits: 2,
    });
    expect(result).toContain("1,234.50");
  });

  it("处理字符串输入", () => {
    const result = formatNumber("1234.5", { locale: "zh-CN" });
    expect(result).toContain("1,234.5");
  });

  it("处理 bigint 输入", () => {
    const result = formatNumber(BigInt(1000000), { locale: "en" });
    expect(result).toContain("1,000,000");
  });

  it("默认 locale 为 zh-CN", () => {
    const result = formatNumber(1000);
    expect(result).toContain("1,000");
  });
});

describe("formatPercent", () => {
  it("默认格式化百分比", () => {
    const result = formatPercent(0.1234, { locale: "zh-CN" });
    expect(result).toContain("12");
    expect(result).toContain("%");
  });

  it("指定小数位数", () => {
    const result = formatPercent(0.1234, {
      locale: "zh-CN",
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    expect(result).toContain("12.3");
    expect(result).toContain("%");
  });

  it("en locale 百分比", () => {
    const result = formatPercent(0.1234, { locale: "en" });
    expect(result).toContain("12");
    expect(result).toContain("%");
  });

  it("0% 的情况", () => {
    const result = formatPercent(0, { locale: "zh-CN" });
    expect(result).toContain("0");
    expect(result).toContain("%");
  });

  it("100% 的情况", () => {
    const result = formatPercent(1, {
      locale: "zh-CN",
      maximumFractionDigits: 0,
    });
    expect(result).toContain("100");
    expect(result).toContain("%");
  });

  it("负百分比", () => {
    const result = formatPercent(-0.05, {
      locale: "zh-CN",
      maximumFractionDigits: 0,
    });
    expect(result).toContain("-5");
    expect(result).toContain("%");
  });

  it("默认 locale 为 zh-CN", () => {
    const result = formatPercent(0.5);
    expect(result).toContain("50");
    expect(result).toContain("%");
  });
});

describe("formatCompactNumber", () => {
  it("en locale 紧凑记法", () => {
    const result = formatCompactNumber(1500, { locale: "en" });
    expect(result).toBe("1.5K");
  });

  it("zh-CN locale 紧凑记法", () => {
    const result = formatCompactNumber(2500000, { locale: "zh-CN" });
    // 中文紧凑记法显示为"250万"
    expect(result).toContain("250");
  });

  it("默认最大小数位为 1", () => {
    const result = formatCompactNumber(1500, { locale: "en" });
    expect(result).toBe("1.5K");
  });

  it("自定义小数位", () => {
    const result = formatCompactNumber(1500, {
      locale: "en",
      maximumFractionDigits: 0,
    });
    expect(result).toBe("2K");
  });

  it("处理百万级别数字", () => {
    const result = formatCompactNumber(2_500_000, { locale: "en" });
    expect(result).toBe("2.5M");
  });

  it("默认 locale 为 zh-CN", () => {
    const result = formatCompactNumber(10000);
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });
});

describe("formatRelativeTime", () => {
  const now = Date.now();

  it("秒级别相对时间", () => {
    const past = new Date(now - 30 * 1000);
    const result = formatRelativeTime(past, "second", { locale: "zh-CN" });
    // -30 秒 → "30 秒前" 或类似表述
    expect(result).toContain("30");
  });

  it("分钟级别相对时间", () => {
    const past = new Date(now - 5 * 60 * 1000);
    const result = formatRelativeTime(past, "minute", { locale: "zh-CN" });
    expect(result).toContain("5");
  });

  it("小时级别相对时间", () => {
    const past = new Date(now - 2 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "hour", { locale: "zh-CN" });
    expect(result).toContain("2");
  });

  it("天级别相对时间", () => {
    const past = new Date(now - 3 * 24 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "day", { locale: "zh-CN" });
    expect(result).toContain("3");
  });

  it("周级别相对时间", () => {
    const past = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "week", { locale: "zh-CN" });
    expect(result).toContain("1");
  });

  it("月级别相对时间", () => {
    const past = new Date(now - 30 * 24 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "month", { locale: "zh-CN" });
    expect(result).toContain("1");
  });

  it("年级别相对时间", () => {
    const past = new Date(now - 365 * 24 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "year", { locale: "zh-CN" });
    expect(result).toContain("1");
  });

  it("未来时间返回正数", () => {
    const future = new Date(now + 3 * 60 * 60 * 1000);
    const result = formatRelativeTime(future, "hour", { locale: "zh-CN" });
    expect(result).toContain("3");
  });

  it("支持 auto 模式", () => {
    const past = new Date(now - 24 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "day", {
      locale: "zh-CN",
      numeric: "auto",
    });
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
  });

  it("en locale 相对时间", () => {
    const past = new Date(now - 3 * 60 * 60 * 1000);
    const result = formatRelativeTime(past, "hour", { locale: "en" });
    expect(result).toContain("3");
  });

  it("接受数字时间戳输入", () => {
    const past = new Date(now - 30 * 1000);
    const result = formatRelativeTime(past.getTime(), "second", {
      locale: "zh-CN",
    });
    expect(result).toContain("30");
  });

  it("接受 ISO 字符串输入", () => {
    const past = new Date(now - 30 * 1000);
    const result = formatRelativeTime(past.toISOString(), "second", {
      locale: "zh-CN",
    });
    expect(result).toContain("30");
  });

  it("无效日期抛出 TypeError", () => {
    expect(() => formatRelativeTime("invalid", "second", { locale: "zh-CN" })).toThrow(TypeError);
  });
});
