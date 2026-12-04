/**
 * 外部项目 OpenAPI 源文件校验测试
 *
 * 覆盖 `docs/API文档聚合接入规范.md` §4 硬性验收清单的机器可判定部分：
 * 文件名/slug、BOM、体积、顶层版本、info/servers、操作可读性、operationId 唯一、
 * 外链 `$ref`、HTML/脚本、security 引用完整性、跨文件重复告警。
 */
import { describe, expect, it } from "bun:test";

import { validateApiDocSources, type ApiDocSourceInput } from "./api-docs-sources";

/** 构造合法基线 spec */
function baseSpec(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: { title: "订单中心 API", version: "1.0.0", description: "## 概述\n订单创建与查询。" },
    servers: [{ url: "https://api.example.com" }],
    tags: [{ name: "order-orders", description: "订单主流程" }],
    components: {
      securitySchemes: { apiKeyAuth: { type: "apiKey", in: "header", name: "Authorization" } },
    },
    paths: {
      "/orders/{id}": {
        get: {
          operationId: "getOrder",
          summary: "查询订单",
          security: [{ apiKeyAuth: [] }],
          responses: { "200": { description: "ok" } },
        },
      },
    },
    ...overrides,
  };
}

/** 构造输入文件 */
function file(spec: unknown, name = "order-center.json"): ApiDocSourceInput {
  return { name, raw: JSON.stringify(spec, null, 2) };
}

/** 取单文件报告的 error 文本 */
function errorsOf(input: ApiDocSourceInput): string[] {
  return validateApiDocSources([input]).reports[0]?.errors ?? [];
}

/** 取单文件报告的 warning 文本 */
function warningsOf(input: ApiDocSourceInput): string[] {
  return validateApiDocSources([input]).reports[0]?.warnings ?? [];
}

describe("validateApiDocSources", () => {
  it("合法文件 → 无 error、无 warning，并提取 slug/title", () => {
    const result = validateApiDocSources([file(baseSpec())]);
    const report = result.reports[0]!;
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.slug).toBe("order-center");
    expect(report.title).toBe("订单中心 API");
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("文件名不符合 <slug>.json → error", () => {
    for (const name of ["Order-Center.json", "order_center.json", "ab.json"]) {
      expect(errorsOf(file(baseSpec(), name)).join()).toContain("文件名");
    }
  });

  it("平台保留 slug（cp-admin）→ error，避免与本项目管理面撞车", () => {
    expect(errorsOf(file(baseSpec(), "cp-admin.json")).join()).toContain("保留");
  });

  it("非 .json 文件进入 sources 目录 → 全局 error（不静默忽略）", () => {
    const result = validateApiDocSources([file(baseSpec(), "order-center.yaml")]);
    expect(result.reports).toHaveLength(0);
    expect(result.errors.join()).toContain("只接受");
  });

  it("UTF-8 BOM → error", () => {
    expect(errorsOf({ name: "order-center.json", raw: `\uFEFF${JSON.stringify(baseSpec())}` }).join()).toContain("BOM");
  });

  it("体积超过 2 MB → error", () => {
    expect(errorsOf({ ...file(baseSpec()), bytes: 2 * 1024 * 1024 + 1 }).join()).toContain("2 MB");
  });

  it("JSON 解析失败 → error", () => {
    expect(errorsOf({ name: "order-center.json", raw: "{ nope" }).join()).toContain("JSON");
  });

  it("Swagger 2.0 或版本字段非法 → error", () => {
    expect(errorsOf(file({ swagger: "2.0", info: {}, paths: {} })).join()).toContain("openapi");
    expect(errorsOf(file(baseSpec({ openapi: "3.2.0" }))).join()).toContain("openapi");
  });

  it("info.title / info.version 缺失或超长 → error", () => {
    expect(errorsOf(file(baseSpec({ info: { version: "1.0.0" } }))).join()).toContain("info.title");
    expect(errorsOf(file(baseSpec({ info: { title: "订单中心", version: "" } }))).join()).toContain("info.version");
    const longTitle = "订".repeat(61);
    expect(errorsOf(file(baseSpec({ info: { title: longTitle, version: "1.0.0" } }))).join()).toContain("info.title");
  });

  it("缺 servers[0].url → error", () => {
    expect(errorsOf(file(baseSpec({ servers: [] }))).join()).toContain("servers[0].url");
  });

  it("没有任何操作 → error", () => {
    expect(errorsOf(file(baseSpec({ paths: { "/orders": { parameters: [] } } }))).join()).toContain("操作");
  });

  it("operation 缺 summary / summary 超 40 字 / 缺 operationId → error，并指出位置", () => {
    const missingSummary = baseSpec({
      paths: { "/orders/{id}": { get: { operationId: "getOrder", responses: {} } } },
    });
    expect(errorsOf(file(missingSummary)).join()).toContain("GET /orders/{id}");

    const longSummary = baseSpec({
      paths: {
        "/orders/{id}": { get: { operationId: "getOrder", summary: "订".repeat(41), responses: {} } },
      },
    });
    expect(errorsOf(file(longSummary)).join()).toContain("40");

    const missingId = baseSpec({
      paths: { "/orders/{id}": { get: { summary: "查询订单", responses: {} } } },
    });
    expect(errorsOf(file(missingId)).join()).toContain("operationId");
  });

  it("同一文档内 operationId 重复 → error", () => {
    const spec = baseSpec({
      paths: {
        "/orders": { get: { operationId: "listOrders", summary: "列表", responses: {} } },
        "/refunds": { get: { operationId: "listOrders", summary: "退款列表", responses: {} } },
      },
    });
    expect(errorsOf(file(spec)).join()).toContain("operationId");
  });

  it("外链 $ref → error，文内 $ref 通过", () => {
    const external = baseSpec({
      paths: {
        "/orders/{id}": {
          get: {
            operationId: "getOrder",
            summary: "查询订单",
            responses: { "200": { $ref: "https://other.example.com/spec.json#/Order" } },
          },
        },
      },
    });
    expect(errorsOf(file(external)).join()).toContain("$ref");

    const internal = baseSpec({
      components: { schemas: { Order: { type: "object" } } },
      paths: {
        "/orders/{id}": {
          get: {
            operationId: "getOrder",
            summary: "查询订单",
            responses: {
              "200": {
                description: "ok",
                content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } },
              },
            },
          },
        },
      },
    });
    expect(errorsOf(file(internal))).toEqual([]);
  });

  it("description 含 <script> → error；含 <br> 类排版标签 → warning", () => {
    const scripted = baseSpec();
    (scripted.info as Record<string, unknown>).description = "## 概述\n<script>alert(1)</script>";
    expect(errorsOf(file(scripted)).join()).toContain("HTML");

    const benign = baseSpec();
    (benign.info as Record<string, unknown>).description = "## 概述\n第一行<br>第二行";
    expect(warningsOf(file(benign)).join()).toContain("HTML");
  });

  it("security 引用了未声明的 scheme → error；未挂 security 的操作 → warning", () => {
    const dangling = baseSpec({
      paths: {
        "/orders": {
          get: {
            operationId: "listOrders",
            summary: "订单列表",
            security: [{ missingAuth: [] }],
            responses: {},
          },
        },
      },
    });
    expect(errorsOf(file(dangling)).join()).toContain("missingAuth");

    const noSecurity = baseSpec({
      paths: {
        "/health": { get: { operationId: "health", summary: "健康检查", responses: {} } },
      },
    });
    expect(warningsOf(file(noSecurity)).join()).toContain("security");
  });

  it("缺 info.description → warning（认证说明必须写在里面）", () => {
    const spec = baseSpec({ info: { title: "订单中心 API", version: "1.0.0" } });
    expect(warningsOf(file(spec)).join()).toContain("info.description");
  });

  it("跨文件重复 title / operationId → 全局 warning（不阻断）", () => {
    const result = validateApiDocSources([file(baseSpec(), "order-center.json"), file(baseSpec(), "order-admin.json")]);
    expect(result.errors).toEqual([]);
    expect(result.warnings.join()).toContain("title");
    expect(result.warnings.join()).toContain("operationId");
  });

  it("忽略非 .json 与隐藏文件（README / .gitkeep）", () => {
    const result = validateApiDocSources([
      { name: "README.md", raw: "# 说明" },
      { name: ".gitkeep", raw: "" },
      file(baseSpec()),
    ]);
    expect(result.reports).toHaveLength(1);
    expect(result.errors).toEqual([]);
  });
});
