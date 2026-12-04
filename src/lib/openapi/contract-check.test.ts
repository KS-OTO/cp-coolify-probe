/**
 * 用户故事：作为 CI 流水线，需要对 oRPC contract 进行一致性检查与文档质量
 * 门禁，以便确保 OpenAPI spec 与最新 contract 保持同步且文档要素齐全
 * （US-API-07，W2 门禁升级）。
 *
 * 验收标准（进程内驱动 checkSpec 纯函数——lcov 可收录、无子进程开销）：
 * - securitySchemes 双通道 + 每操作 security/summary/description 齐全 + 公开
 *   白名单精确匹配 → 通过（返回空清单）
 * - 缺域 / 缺 securitySchemes / 操作缺 security / 缺 description /
 *   公开路径超出白名单 / 白名单路径未声明公开 → 失败清单非空
 */
import { describe, it, expect } from "bun:test";

import { checkSpec } from "./contract-check";

/** 受保护操作（双通道 security + 齐全文档要素） */
function protectedOperation(description = "管理员分页查询业务数据的完整中文描述示例。权限：users.view"): object {
  return {
    summary: "示例操作",
    description,
    security: [{ cookieAuth: [] }, { apiKeyAuth: [] }],
    "x-permission": "users.view",
  };
}

/** 公开操作（显式 security: []） */
function publicOperation(): object {
  return {
    summary: "公开操作",
    description: "游客可访问的公开内容端点，无需任何认证凭证即可调用。",
    security: [],
  };
}

/** 十域代表路径 + 五个公开白名单路径 */
const DOMAIN_PATHS: Record<string, string> = {
  users: "/users",
  roles: "/roles",
  organizations: "/organizations",
  oauth: "/oauth/providers",
  audit: "/audit/login-logs",
  "api-keys": "/api-keys",
  profile: "/profile",
  notifications: "/notifications",
  system: "/system/status",
  content: "/admin/placements",
  "rule-data": "/rule-data/stats",
};

const PUBLIC_PATHS = ["/health", "/oauth/public-providers", "/banners", "/announcements", "/announcements/{id}"];

function buildSpec(): object {
  const paths: Record<string, object> = {};
  for (const path of Object.values(DOMAIN_PATHS)) {
    paths[path] = { get: protectedOperation() };
  }
  for (const path of PUBLIC_PATHS) {
    paths[path] = { get: publicOperation() };
  }
  return {
    openapi: "3.2.0",
    components: { securitySchemes: { cookieAuth: {}, apiKeyAuth: {} } },
    paths,
  };
}

describe("checkSpec（oRPC 契约/文档质量门禁）", () => {
  it("门禁全项通过（域齐全 + security 全声明 + 白名单精确 + description 达标）→ 空清单", () => {
    expect(checkSpec(buildSpec())).toEqual([]);
  });

  it("缺域 → 失败清单含缺失域名", () => {
    const spec = buildSpec() as { paths: Record<string, unknown> };
    delete spec.paths["/roles"];

    const failures = checkSpec(spec);

    expect(failures.some((f) => f.includes("roles"))).toBe(true);
  });

  it("缺失 securitySchemes → 失败（F-02 门禁）", () => {
    const spec = buildSpec() as { components?: object };
    delete spec.components;
    const specTyped = spec as unknown as Parameters<typeof checkSpec>[0];

    expect(checkSpec(specTyped).some((f) => f.includes("cookieAuth"))).toBe(true);
  });

  it("操作缺失 security 声明 → 失败（未声明认证即失败）", () => {
    const spec = buildSpec() as { paths: Record<string, Record<string, object>> };
    spec.paths["/users"].get = { summary: "s", description: "x".repeat(25) };

    const failures = checkSpec(spec);

    expect(failures.some((f) => f.includes("/users") && f.includes("security"))).toBe(true);
  });

  it("description 缺失或不足 20 字符 → 失败（F-01 门禁）", () => {
    const spec = buildSpec() as { paths: Record<string, Record<string, object>> };
    spec.paths["/users"].get = protectedOperation("太短");
    const specTyped = spec as unknown as Parameters<typeof checkSpec>[0];

    const failures = checkSpec(specTyped);

    expect(failures.some((f) => f.includes("/users") && f.includes("description"))).toBe(true);
  });

  it("公开路径超出白名单 → 失败（/users 不得公开）", () => {
    const spec = buildSpec() as { paths: Record<string, Record<string, object>> };
    spec.paths["/users"].get = publicOperation();
    const specTyped = spec as unknown as Parameters<typeof checkSpec>[0];

    const failures = checkSpec(specTyped);

    expect(failures.some((f) => f.includes("超出白名单"))).toBe(true);
  });

  it("白名单公开路径未声明公开 → 失败（双向比对）", () => {
    const spec = buildSpec() as { paths: Record<string, Record<string, object>> };
    spec.paths["/health"].get = protectedOperation();
    const specTyped = spec as unknown as Parameters<typeof checkSpec>[0];

    const failures = checkSpec(specTyped);

    expect(failures.some((f) => f.includes("/health"))).toBe(true);
  });

  it("受保护操作缺失 x-permission → 失败（issue #114）", () => {
    const spec = buildSpec() as { paths: Record<string, Record<string, object>> };
    const op = spec.paths["/users"].get as Record<string, unknown>;
    delete op["x-permission"];
    expect(checkSpec(spec).some((f) => f.includes("/users") && f.includes("x-permission"))).toBe(true);
  });

  it("公开操作携带 x-permission → 失败", () => {
    const spec = buildSpec() as { paths: Record<string, Record<string, object>> };
    const op = spec.paths["/health"].get as Record<string, unknown>;
    op["x-permission"] = "users.view";
    expect(checkSpec(spec).some((f) => f.includes("/health") && f.includes("x-permission"))).toBe(true);
  });

  it("App spec 走 scope=app：跳过域/白名单，但仍要求受保护操作声明认证级", () => {
    const appSpec = {
      paths: {
        "/api/v1/rules": {
          get: {
            summary: "规则列表",
            description: "返回当前 App 用户的规则文件分页列表，仅本人资源。",
            security: [{ appJwtAuth: [] }],
            "x-auth": "authenticated",
          },
        },
      },
    };
    expect(checkSpec(appSpec, { scope: "app" })).toEqual([]);

    const missingAuth = structuredClone(appSpec) as typeof appSpec;
    delete (missingAuth.paths["/api/v1/rules"].get as Record<string, unknown>)["x-auth"];
    expect(checkSpec(missingAuth, { scope: "app" }).some((f) => f.includes("x-auth"))).toBe(true);
  });
});
