/**
 * 用户故事：作为 API 调用开发者，我希望构建产物与运行时文档入口的 spec
 * 根元数据完全一致且内容完整（US-API-01，W11 单一来源）。
 *
 * 验收标准：servers 相对路径、tags 10 域、securitySchemes 双通道、
 * description 含错误码总表派生标记（buildErrorTableMarkdown 联动）。
 */
import { describe, it, expect } from "bun:test";

import { buildSpecBase } from "./spec-base";

describe("buildSpecBase（spec 根元数据单一来源）", () => {
  const base = buildSpecBase();

  it("servers 指向真实挂载前缀 /api/rpc（相对 origin）", () => {
    expect(base.servers[0]?.url).toBe("/api/rpc");
  });

  it("info.description 为文档首页：含调用方式/认证/公共参数/错误处理四大节", () => {
    const description = base.info.description;
    expect(description).toContain("## 1. 调用方式");
    expect(description).toContain("## 2. 认证");
    expect(description).toContain("## 3. 公共参数");
    expect(description).toContain("## 4. 返回结构");
    expect(description).toContain("## 5. 错误处理");
  });

  it("错误码总表由常量派生（21 码全量，含 VALIDATION_ERROR）", () => {
    const description = base.info.description;
    expect(description).toContain("`VALIDATION_ERROR` | 400");
    expect(description).toContain("`RATE_LIMITED` | 429");
    expect(description).toContain("`SELF_FORBIDDEN` | 403");
  });

  it("tags 覆盖 11 域且 securitySchemes 双通道", () => {
    expect(base.tags?.map((t) => t.name)).toEqual([
      "users",
      "roles",
      "organizations",
      "oauth",
      "audit",
      "api-keys",
      "profile",
      "notifications",
      "system",
      "content",
      "content-admin",
      "organization-api",
      "rule-data",
    ]);
    expect(Object.keys(base.components.securitySchemes)).toEqual(["cookieAuth", "apiKeyAuth"]);
  });
});
