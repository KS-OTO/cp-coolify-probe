/**
 * JSON 响应工具测试。
 *
 * 用户故事（#96 错误契约）：状态码与载荷正确，且全部响应 no-store。
 */
import { describe, expect, it } from "bun:test";

import { buildPageCacheRules, DYNAMIC_PAGE_CACHE_HEADERS, jsonResponseNoStore, withNoStore } from "./json-response";

describe("jsonResponseNoStore", () => {
  it("序列化载荷、携带状态码与 no-store 缓存头", async () => {
    const response = jsonResponseNoStore({ error: "UNAUTHORIZED" }, 401);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "UNAUTHORIZED" });
  });
});

describe("withNoStore", () => {
  it("强制 no-store 并追加 Vary: Cookie", () => {
    const response = new Response("ok", { headers: { "cache-control": "public, max-age=86400" } });
    const result = withNoStore(response);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(result.headers.get("vary")).toContain("Cookie");
  });

  it("Vary: Cookie 幂等（大小写/多值不重复追加）", () => {
    const response = new Response("ok", { headers: { vary: "cookie, Accept-Encoding" } });
    withNoStore(response);
    expect(response.headers.get("vary")).toBe("cookie, Accept-Encoding");
  });
});

describe("页面级缓存头（A-06 源站纵深）", () => {
  it("DYNAMIC_PAGE_CACHE_HEADERS 恒为 private, no-store + Vary: Cookie", () => {
    expect([...DYNAMIC_PAGE_CACHE_HEADERS]).toEqual([
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Vary", value: "Cookie" },
    ]);
  });

  it("buildPageCacheRules 覆盖 locale 前缀与无 matcher 遗漏面（/、/_not-found）", () => {
    const rules = buildPageCacheRules({ "/": [{ key: "X-Test", value: "1" }] });
    expect(rules.map((rule) => rule.source)).toEqual(["/:locale(zh-CN|zh-HK|en)/:path*", "/", "/_not-found"]);
    expect(rules[1]?.headers).toEqual([
      { key: "X-Test", value: "1" },
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Vary", value: "Cookie" },
    ]);
  });

  it("无附加头时规则仅含缓存头", () => {
    const rules = buildPageCacheRules();
    expect(rules[0]?.headers).toEqual([...DYNAMIC_PAGE_CACHE_HEADERS]);
  });
});
