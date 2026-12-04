import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 外部文档域装载测试。
 *
 * 重点不是复刻校验器的全部规则（那是 `scripts/lib/api-docs-sources.test.ts`），
 * 而是保证读取侧**绝不因单个坏文件拖垮整个文档站**：坏文件跳过、好文件照常返回。
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  buildDocsSources,
  type ExternalApiDocSource,
  loadExternalApiDocSources,
  SELF_DOCS_SLUG,
} from "./external-sources";

let dir: string;
let warnings: string[];
const originalWarn = console.warn;

function writeSource(name: string, content: unknown): void {
  writeFileSync(join(dir, name), typeof content === "string" ? content : JSON.stringify(content));
}

function spec(title: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: { title, version: "1.0.0" },
    servers: [{ url: "https://api.example.com" }],
    paths: { "/ping": { get: { summary: "健康检查", operationId: "ping" } } },
    ...extra,
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "api-docs-sources-"));
  warnings = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(String(args[0]));
  };
});

afterEach(() => {
  console.warn = originalWarn;
  rmSync(dir, { recursive: true, force: true });
});

describe("loadExternalApiDocSources", () => {
  it("目录不存在时返回空数组（尚无外部项目接入属正常状态）", () => {
    expect(loadExternalApiDocSources(join(dir, "missing"))).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("读取文档域：slug 取文件名、title 取 info.title、spec 原样透传", () => {
    writeSource("order-center.json", spec("订单中心 API"));

    const sources = loadExternalApiDocSources(dir);

    expect(sources).toHaveLength(1);
    expect(sources[0]?.slug).toBe("order-center");
    expect(sources[0]?.title).toBe("订单中心 API");
    expect(sources[0]?.spec).toMatchObject({ openapi: "3.1.0", info: { title: "订单中心 API" } });
    expect(warnings).toEqual([]);
  });

  it("按标题排序，保证侧栏顺序稳定", () => {
    writeSource("billing.json", spec("计费与账单"));
    writeSource("order-center.json", spec("订单中心 API"));

    // 中文按拼音排序：「订单中心(d)」在「计费(j)」之前
    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["order-center", "billing"]);
  });

  it("README 与隐藏文件静默忽略（不产生告警）", () => {
    writeFileSync(join(dir, "README.md"), "# 说明");
    writeFileSync(join(dir, ".gitkeep"), "");
    writeSource("order-center.json", spec("订单中心 API"));

    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["order-center"]);
    expect(warnings).toEqual([]);
  });

  it("非 <slug>.json 文件跳过并告警（不会被静默吞掉）", () => {
    writeSource("Bad_Name.yaml", "openapi: 3.1.0");

    expect(loadExternalApiDocSources(dir)).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("文件名必须是 <slug>.json");
  });

  it("坏 JSON 跳过，同目录的合法文件照常加载", () => {
    writeSource("broken.json", "{ not json");
    writeSource("billing.json", spec("计费与账单"));

    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["billing"]);
    expect(warnings[0]).toContain("不是合法 JSON");
  });

  it("Swagger 2.0 跳过（校验器已拦，读取侧也就不渲染）", () => {
    writeSource("legacy.json", { swagger: "2.0", info: { title: "旧服务" }, paths: {} });

    expect(loadExternalApiDocSources(dir)).toEqual([]);
    expect(warnings).toHaveLength(1);
  });

  it("缺 servers / paths / 标题时跳过（渲染器需要展示名与服务地址）", () => {
    writeSource("no-servers.json", { openapi: "3.1.0", info: { title: "无地址" }, paths: {} });
    writeSource("no-paths.json", {
      openapi: "3.1.0",
      info: { title: "空契约" },
      servers: [{ url: "https://api.example.com" }],
      paths: {},
    });
    writeSource("blank-title.json", {
      openapi: "3.1.0",
      info: { title: "   " },
      servers: [{ url: "https://api.example.com" }],
      paths: { "/a": {} },
    });

    expect(loadExternalApiDocSources(dir)).toEqual([]);
    expect(warnings).toHaveLength(3);
  });

  it("超过 2 MB 跳过（避免运行时吃进超大 spec）", () => {
    writeSource("huge.json", JSON.stringify(spec("超大", { padding: "x".repeat(2 * 1024 * 1024) })));

    expect(loadExternalApiDocSources(dir)).toEqual([]);
    expect(warnings[0]).toContain("2 MB");
  });

  it("BOM 前缀不影响解析（编辑器保存习惯）", () => {
    writeSource("bom.json", `\uFEFF${JSON.stringify(spec("带 BOM"))}`);

    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["bom"]);
  });

  it("dev/test 环境不缓存：新增文件下一次调用即可见", () => {
    expect(loadExternalApiDocSources(dir)).toEqual([]);

    writeSource("order-center.json", spec("订单中心 API"));

    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["order-center"]);
  });

  it("平台保留 slug（cp-admin.json）被跳过并告警，不覆盖自身条目", () => {
    writeSource("cp-admin.json", spec("冒名顶替"));
    writeSource("order-center.json", spec("订单中心 API"));

    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["order-center"]);
    expect(warnings.join()).toContain("保留");
  });

  it("文件读取失败（同名路径是目录）跳过并告警，不拖垮整站", () => {
    mkdirSync(join(dir, "unreadable.json"), { recursive: true });
    writeSource("order-center.json", spec("订单中心 API"));

    expect(loadExternalApiDocSources(dir).map((s) => s.slug)).toEqual(["order-center"]);
    expect(warnings[0]).toContain("读取失败");
  });

  it("目录读取失败（路径是文件而非目录）时返回空数组而非抛错", () => {
    mkdirSync(join(dir, "nested"), { recursive: true });
    writeSource("order-center.json", spec("订单中心 API"));

    expect(loadExternalApiDocSources(join(dir, "order-center.json"))).toEqual([]);
  });
});

describe("buildDocsSources", () => {
  it("无外部域时返回 null（保持单文档 UI，不渲染切换器）", () => {
    expect(buildDocsSources("Open Template Base API", [])).toBeNull();
  });

  it("本项目排第一且指向自身 spec，外部域经同域端点暴露", () => {
    const external: ExternalApiDocSource[] = [
      { slug: "order-center", title: "订单中心 API", spec: {} },
      { slug: "billing", title: "计费中心 API", spec: {} },
    ];

    expect(buildDocsSources("Open Template Base API", external)).toEqual([
      {
        slug: SELF_DOCS_SLUG,
        title: "Open Template Base API",
        url: "/api/rpc/docs/spec.json",
      },
      { slug: "order-center", title: "订单中心 API", url: "/api/rpc/docs/sources/order-center" },
      { slug: "billing", title: "计费中心 API", url: "/api/rpc/docs/sources/billing" },
    ]);
  });
});
