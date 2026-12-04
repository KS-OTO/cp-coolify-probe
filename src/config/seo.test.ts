/**
 * SEO 共享配置测试。
 *
 * 断言契约：
 * - SITE_URL 无尾斜杠（兼容环境变量带斜杠输入）
 * - PUBLIC_ROUTES / DISALLOWED_ROUTES 为公开/私有路由单一事实源
 * - ROBOTS_DISALLOW_PATTERNS 派生自 DISALLOWED_ROUTES（prefix-all 通配）
 * - robotsAllowPatterns 覆盖全部语言前缀的公开路由
 */
import { describe, it, expect } from "bun:test";

import { DISALLOWED_ROUTES, PUBLIC_ROUTES, ROBOTS_DISALLOW_PATTERNS, SITE_URL, robotsAllowPatterns } from "./seo";

describe("seo 共享配置", () => {
  it("SITE_URL 应无尾斜杠", () => {
    expect(SITE_URL.endsWith("/")).toBe(false);
  });

  it("PUBLIC_ROUTES 应包含首页与登录/注册", () => {
    expect(PUBLIC_ROUTES).toContain("/");
    expect(PUBLIC_ROUTES).toContain("/auth/login");
    expect(PUBLIC_ROUTES).toContain("/auth/register");
  });

  it("DISALLOWED_ROUTES 应包含后台/仪表盘/API/认证段", () => {
    expect(DISALLOWED_ROUTES).toEqual(["/admin", "/dashboard", "/api", "/auth"]);
  });

  it("ROBOTS_DISALLOW_PATTERNS 应为语言前缀通配模式", () => {
    expect(ROBOTS_DISALLOW_PATTERNS).toEqual(["/*/admin", "/*/dashboard", "/*/api", "/*/auth"]);
  });

  it("robotsAllowPatterns 应覆盖三语公开路由且不含根路径", () => {
    const patterns = robotsAllowPatterns();
    expect(patterns).toContain("/zh-CN/auth/login");
    expect(patterns).toContain("/zh-HK/auth/login");
    expect(patterns).toContain("/en/auth/login");
    expect(patterns).toContain("/zh-CN/auth/register");
    expect(patterns).not.toContain("/zh-CN");
  });
});
