/**
 * openapi-base 单测（issue #110 文档面）：App REST spec 根元数据形状。
 *
 * 文档质量口径（W2/R7 对齐）：info 完整、servers 不得重复 /api/v1 前缀、
 * securitySchemes 声明 App JWT 通道（与管理面双通道隔离）。
 */
import { describe, expect, it } from "bun:test";

import { APP_VERSION } from "@/lib/version";

import { APP_SECURITY_SCHEMES, SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN, buildAppSpecBase } from "./openapi-base";

describe("buildAppSpecBase", () => {
  const base = buildAppSpecBase();

  it("info：标题/版本（version.json 单一来源）/描述齐备", () => {
    expect(base.info.title).toBe("Open Template Base App API");
    expect(base.info.version).toBe(APP_VERSION);
    expect(base.info.description.length).toBeGreaterThanOrEqual(20);
    expect(base.info.description).toContain("/api/v1");
  });

  it("servers 为根相对路径（契约 path 已含 /api/v1 前缀，禁止双重前缀）", () => {
    expect(base.servers[0]?.url).toBe("/");
    expect(base.servers[0]?.url).not.toContain("/api/v1");
  });

  it("tags 覆盖全部 9 个域分组（与 app-v1.json 的 op.tags 一一对应）", () => {
    expect(base.tags.map((tag) => tag.name)).toEqual([
      "devices",
      "rule-data",
      "entries",
      "policies",
      "network-policy",
      "stats",
      "notifications",
      "feedback",
      "diagnostics",
    ]);
    for (const tag of base.tags) expect(tag.description.length).toBeGreaterThanOrEqual(10);
  });

  it("securitySchemes 含 App JWT 与设备令牌双通道（与管理面隔离）", () => {
    expect(Object.keys(base.components.securitySchemes)).toEqual([SECURITY_APP_JWT, SECURITY_DEVICE_TOKEN]);
    expect(base.components.securitySchemes[SECURITY_APP_JWT]).toEqual(APP_SECURITY_SCHEMES[SECURITY_APP_JWT]);
    expect(base.components.securitySchemes[SECURITY_DEVICE_TOKEN]).toEqual(APP_SECURITY_SCHEMES[SECURITY_DEVICE_TOKEN]);
    const scheme = APP_SECURITY_SCHEMES[SECURITY_APP_JWT];
    expect(scheme.type).toBe("http");
    expect(scheme.scheme).toBe("bearer");
    expect(scheme.bearerFormat).toBe("JWT");
  });
});
