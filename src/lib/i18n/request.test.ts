/**
 * next-intl 请求级配置（request.ts）单元测试
 *
 * 用户故事：
 * - 作为开发者，我希望 getRequestConfig 为 NextIntlClientProvider 提供校验后的 locale 与 timeZone
 * - 作为路由守卫，我希望非法/缺失的 locale 回退到默认语言 zh-CN
 * - 作为开发者，我希望 timeZone 可由环境变量 DEFAULT_TIME_ZONE 覆盖，未配置时默认 Asia/Shanghai
 * - 作为开发者，我希望 request.ts 不加载 messages（翻译职责归 intlayer）
 *
 * 说明：测试直接调用 `createRequestConfig` 工厂（next-intl 的 `getRequestConfig`
 * 包装在 default export 上，其解析路径在 Bun 测试环境下不可 mock）。
 */
import { afterEach, describe, expect, it } from "bun:test";

import requestConfig, { createRequestConfig } from "./request";

// 记录原始环境变量，避免测试间相互污染
const originalTimeZone = process.env.DEFAULT_TIME_ZONE;

afterEach(() => {
  if (originalTimeZone === undefined) {
    delete process.env.DEFAULT_TIME_ZONE;
  } else {
    process.env.DEFAULT_TIME_ZONE = originalTimeZone;
  }
});

describe("createRequestConfig（请求配置工厂）", () => {
  it("返回 { locale, timeZone, messages: {} } 形状（空 messages 供 next-intl 运行时）", async () => {
    const config = await createRequestConfig({
      requestLocale: Promise.resolve("en"),
    });

    expect(config).toHaveProperty("locale");
    expect(config).toHaveProperty("timeZone");
    expect(config.messages).toEqual({});
  });

  it("有效 locale 原样透传", async () => {
    await expect(createRequestConfig({ requestLocale: Promise.resolve("en") })).resolves.toEqual({
      locale: "en",
      timeZone: "Asia/Shanghai",
      messages: {},
    });

    await expect(createRequestConfig({ requestLocale: Promise.resolve("zh-HK") })).resolves.toEqual({
      locale: "zh-HK",
      timeZone: "Asia/Shanghai",
      messages: {},
    });
  });

  it("非法 locale 回退到默认语言 zh-CN", async () => {
    await expect(createRequestConfig({ requestLocale: Promise.resolve("ja") })).resolves.toEqual({
      locale: "zh-CN",
      timeZone: "Asia/Shanghai",
      messages: {},
    });
  });

  it("缺失 locale（undefined）回退到默认语言 zh-CN", async () => {
    await expect(createRequestConfig({ requestLocale: Promise.resolve(undefined) })).resolves.toEqual({
      locale: "zh-CN",
      timeZone: "Asia/Shanghai",
      messages: {},
    });
  });

  it("timeZone 优先取环境变量 DEFAULT_TIME_ZONE", async () => {
    process.env.DEFAULT_TIME_ZONE = "America/New_York";

    await expect(createRequestConfig({ requestLocale: Promise.resolve("en") })).resolves.toEqual({
      locale: "en",
      timeZone: "America/New_York",
      messages: {},
    });
  });

  it("未配置 DEFAULT_TIME_ZONE 时默认 Asia/Shanghai", async () => {
    delete process.env.DEFAULT_TIME_ZONE;

    await expect(createRequestConfig({ requestLocale: Promise.resolve("en") })).resolves.toEqual({
      locale: "en",
      timeZone: "Asia/Shanghai",
      messages: {},
    });
  });

  it("DEFAULT_TIME_ZONE 为空白值时回退 Asia/Shanghai（避免 Intl RangeError）", async () => {
    process.env.DEFAULT_TIME_ZONE = "   ";

    await expect(createRequestConfig({ requestLocale: Promise.resolve("en") })).resolves.toEqual({
      locale: "en",
      timeZone: "Asia/Shanghai",
      messages: {},
    });
  });
});

describe("request 默认导出", () => {
  it("为 getRequestConfig 包装后的函数（next-intl plugin 消费入口）", () => {
    // 默认导出即 `getRequestConfig(createRequestConfig)` 的返回值，
    // 仅断言其为可调用函数，避免在测试环境触发 next-intl 客户端 stub
    expect(typeof requestConfig).toBe("function");
  });
});
