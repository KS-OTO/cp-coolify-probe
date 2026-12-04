/**
 * 用户故事：作为 API 调用开发者，我希望每个操作的文档写明认证方式，
 * 以便编码前区分公开与受保护端点（US-API-02 / US-API-08）。
 *
 * 验收标准：
 * - protectedSpec 附加 cookieAuth + apiKeyAuth 双通道声明
 * - publicSpec 显式置空 security（游客态可判定）
 * - OPENAPI_SECURITY_SCHEMES 含双 scheme 定义（generator 单一来源）
 * - 公开端点白名单含 5 个已知公开路径
 */
import { describe, it, expect } from "bun:test";

import { sessionCookieName } from "@/lib/auth/session-cookie";

import {
  OPENAPI_SECURITY_SCHEMES,
  PUBLIC_OPERATION_PATHS,
  organizationKeySpec,
  protectedSpec,
  publicSpec,
  SECURITY_API_KEY,
  SECURITY_COOKIE,
} from "./security";

describe("OpenAPI 安全声明单一来源", () => {
  it("protectedSpec 在 operation 上附加双通道 security 声明并保留原字段", () => {
    const operation = { summary: "用户分页列表", responses: { "200": {} } };

    const result = protectedSpec(operation);

    expect(result.security).toEqual([{ [SECURITY_COOKIE]: [] }, { [SECURITY_API_KEY]: [] }]);
    // 原 operation 字段不被 spec 回调吞掉（oRPC 生成器依赖合并语义）
    expect(result.summary).toBe("用户分页列表");
    expect(result.responses).toEqual({ "200": {} });
  });

  it("publicSpec 显式置空 security（不继承任何 scheme）", () => {
    const result = publicSpec({ summary: "健康检查" });

    expect(result.security).toEqual([]);
    expect(result.summary).toBe("健康检查");
  });

  it("organizationKeySpec 只声明 API Key 通道（D11，不继承浏览器 Cookie）", () => {
    const result = organizationKeySpec({ summary: "组织 API" });
    expect(result.security).toEqual([{ [SECURITY_API_KEY]: [] }]);
    expect(result.summary).toBe("组织 API");
  });

  it("OPENAPI_SECURITY_SCHEMES 定义 cookie 与 bearer 双 scheme", () => {
    // cookie 名与部署同源：https 下 better-auth 实际签发 __Secure- 前缀（见 session-cookie.ts）
    expect(OPENAPI_SECURITY_SCHEMES[SECURITY_COOKIE]).toMatchObject({
      type: "apiKey",
      in: "cookie",
      name: sessionCookieName(),
    });
    expect(OPENAPI_SECURITY_SCHEMES[SECURITY_API_KEY]).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
  });

  it("公开端点白名单覆盖 5 个已知公开路径", () => {
    expect(Object.keys(PUBLIC_OPERATION_PATHS).toSorted()).toEqual(
      ["/announcements", "/announcements/{id}", "/banners", "/health", "/oauth/public-providers"].toSorted(),
    );
  });
});
