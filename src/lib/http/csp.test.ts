/**
 * CSP 构造单测：Turnstile 三处源（script/frame/connect）必须齐备，
 * 生产收紧 `unsafe-eval`，/api-docs 保持独立白名单。
 */
import { describe, expect, it } from "bun:test";

import { buildApiDocsCsp, buildBaseCsp, readDirective, TURNSTILE_ORIGIN } from "./csp";

describe("buildBaseCsp", () => {
  it("script-src 放行 Turnstile 脚本源（否则 window.turnstile 永不出现）", () => {
    expect(readDirective(buildBaseCsp(true), "script-src")).toContain(TURNSTILE_ORIGIN);
  });

  it("frame-src 显式放行 Turnstile（未声明会回落到 default-src 'self'）", () => {
    const frameSrc = readDirective(buildBaseCsp(true), "frame-src");
    expect(frameSrc).not.toBeNull();
    expect(frameSrc).toContain(TURNSTILE_ORIGIN);
  });

  it("connect-src 放行 Turnstile 校验请求与 RUM 上报", () => {
    const connectSrc = readDirective(buildBaseCsp(true), "connect-src") ?? "";
    expect(connectSrc).toContain(TURNSTILE_ORIGIN);
    expect(connectSrc).toContain("https://rumt-zh.com");
  });

  it("生产不含 unsafe-eval，开发保留（HMR/React Refresh 需要）", () => {
    expect(buildBaseCsp(true)).not.toContain("unsafe-eval");
    expect(buildBaseCsp(false)).toContain("unsafe-eval");
  });

  it("仍是拒绝框架嵌套与对象嵌入的页面 CSP", () => {
    const csp = buildBaseCsp(true);
    expect(readDirective(csp, "frame-ancestors")).toBe("'none'");
    expect(readDirective(csp, "object-src")).toBe("'none'");
    expect(readDirective(csp, "form-action")).toBe("'self'");
  });
});

describe("buildApiDocsCsp", () => {
  it("独立放行 Scalar CDN，且不与基础 CSP 拼接", () => {
    const csp = buildApiDocsCsp(true);
    expect(readDirective(csp, "script-src")).toContain("https://cdn.jsdelivr.net");
    expect(csp.match(/script-src/g)).toHaveLength(1);
  });

  it("文档页无需 Turnstile 源（不渲染人机验证）", () => {
    expect(buildApiDocsCsp(true)).not.toContain(TURNSTILE_ORIGIN);
  });
});

describe("readDirective", () => {
  it("未声明返回 null，声明但无值返回空串", () => {
    expect(readDirective("default-src 'self'", "frame-src")).toBeNull();
    expect(readDirective("report-uri; default-src 'self'", "report-uri")).toBe("");
  });
});
