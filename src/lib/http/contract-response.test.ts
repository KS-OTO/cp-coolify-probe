/**
 * 挂载点契约收口测试。
 *
 * 用户故事（T-23 / C-01 / C-08）：未匹配路由必须返回统一信封 404，且缓存策略
 * 只在 handler 未声明时兜底 —— 否则 bootstrap 的 `public, max-age=60` 与
 * `ETag/304` 永远打不通（审查 B-2）。
 */
import { describe, expect, it } from "bun:test";

import { ENVELOPE_KEYS } from "@/lib/contract/envelope";
import { requestIdFromEnvelope } from "@/lib/request-context";

import {
  ROUTE_NOT_FOUND_CODE,
  CONDITIONAL_NOT_MODIFIED_HEADER,
  applyConditionalNotModified,
  applyContractCachePolicy,
  traceIdFromRequestId,
  unmatchedRouteResponse,
} from "./contract-response";

const CONTEXT = {
  requestId: "0199a1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b",
  traceId: "0199a1b23c4d7e5f8a9b0c1d2e3f4a5b",
};

describe("applyContractCachePolicy", () => {
  it("handler 未声明缓存时补 no-store 与 Vary: Cookie", () => {
    const response = applyContractCachePolicy(new Response("ok"));
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("vary")).toContain("Cookie");
  });

  it("已声明 public 缓存时原样保留且不追加 Vary: Cookie", () => {
    const response = applyContractCachePolicy(
      new Response("ok", { headers: { "cache-control": "public, max-age=60" } }),
    );
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    expect(response.headers.get("vary")).toBeNull();
  });

  it("304 响应的 ETag 不被覆盖", () => {
    const response = applyContractCachePolicy(
      new Response(null, {
        status: 304,
        headers: { etag: 'W/"bootstrap-abc"', "cache-control": "public, max-age=0" },
      }),
    );
    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe('W/"bootstrap-abc"');
  });

  it("已有大小写不同的 Vary 时不重复追加 Cookie", () => {
    const response = applyContractCachePolicy(new Response("ok", { headers: { vary: "cookie" } }));
    expect(response.headers.get("vary")).toBe("cookie");
  });
});

describe("unmatchedRouteResponse", () => {
  it("返回 404 EC-902 的统一信封", async () => {
    const response = unmatchedRouteResponse(CONTEXT);
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe(CONTEXT.requestId);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.code).toBe(ROUTE_NOT_FOUND_CODE);
    expect(body.messageKey).toBe("error.routeNotFound");
    expect(body.message).toBeNull();
    expect(body.data).toBeNull();
    // body 带 `req_` 前缀（跨仓字段），解码后必须与 `x-request-id` 逐字相等
    expect(body.requestId).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(requestIdFromEnvelope(String(body.requestId))).toBe(response.headers.get("x-request-id") ?? "");
    expect(Object.keys(body).toSorted()).toEqual([...ENVELOPE_KEYS].toSorted());
  });
});

describe("traceIdFromRequestId", () => {
  it("UUIDv7 去横线得到 32 位 hex", () => {
    expect(traceIdFromRequestId(CONTEXT.requestId)).toBe(CONTEXT.traceId);
  });

  it("非 UUID 输入仍返回 32 位 hex", () => {
    const traceId = traceIdFromRequestId("req_TEST-1");
    expect(traceId).toHaveLength(32);
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("applyConditionalNotModified", () => {
  it("标记头命中时改写成 304 空体，并保留 ETag / X-Policy-Revision", () => {
    const response = applyConditionalNotModified(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          [CONDITIONAL_NOT_MODIFIED_HEADER]: "1",
          etag: 'W/"abc"',
          "x-policy-revision": "7",
          "cache-control": "private, no-cache",
          "content-type": "application/json",
        },
      }),
    );

    expect(response.status).toBe(304);
    expect(response.body).toBeNull();
    expect(response.headers.get("etag")).toBe('W/"abc"');
    expect(response.headers.get("x-policy-revision")).toBe("7");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    // 304 不得带实体头
    expect(response.headers.get(CONDITIONAL_NOT_MODIFIED_HEADER)).toBeNull();
    expect(response.headers.get("content-type")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
  });

  it("无标记头时原样返回（含普通 304）", () => {
    const response = new Response("ok", { status: 200, headers: { etag: 'W/"abc"' } });
    expect(applyConditionalNotModified(response)).toBe(response);
  });
});
