/**
 * 错误信封归一化单元测试（D1 收口）。
 *
 * 覆盖：成功透传 / 非 JSON 与空体 / 目录码逐字保留 / 内置码映射 /
 * 状态兜底 / data 白名单 / 未登记码降级。
 */

import { beforeEach, describe, expect, it } from "bun:test";

import type { Envelope } from "@/lib/contract/envelope";

import { normalizeErrorEnvelope, oversizedBodyResponse, STATUS_FALLBACK_CODE } from "./error-envelope";

const CTX = { requestId: "01954c1a-0000-7000-8000-000000000001", traceId: "a".repeat(32) };

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("normalizeErrorEnvelope", () => {
  beforeEach(() => {});

  it("成功响应（<400）原对象透传", async () => {
    const response = jsonResponse(200, { any: "thing" });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out).toBe(response);
  });

  it("目录业务码逐字保留 code，补齐 7 字段，message 恒 null", async () => {
    const response = jsonResponse(409, {
      defined: true,
      code: "EC-98",
      message: "deviceProof 重放",
    });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(409);
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-98");
    expect(body.messageKey).toBe("error.replayDetected");
    expect(body.message).toBeNull();
    expect(body.data).toBeNull();
    expect(body.traceId).toBe(CTX.traceId);
    expect(body.requestId).toMatch(/^req_/);
    expect(Object.keys(body).toSorted()).toEqual(
      ["code", "data", "message", "messageKey", "requestId", "serverTime", "traceId"].toSorted(),
    );
  });

  it("内置码映射：BAD_REQUEST → EC-54（400 保留）", async () => {
    const response = jsonResponse(400, {
      defined: false,
      code: "BAD_REQUEST",
      message: "输入参数校验失败",
    });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(400);
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-54");
    expect(body.messageKey).toBe("error.contractFieldMissing");
  });

  it("内置码映射：RATE_LIMITED → EC-05（429），data 保留 code 与 retryAfter，丢弃内部键", async () => {
    const response = jsonResponse(
      429,
      {
        defined: true,
        code: "RATE_LIMITED",
        message: "触发限流",
        data: { code: "HEARTBEAT_RATE_LIMITED", retryAfter: 59, issues: [{ secret: true }] },
      },
      { "retry-after": "59" },
    );
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(429);
    expect(out.headers.get("retry-after")).toBe("59");
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-05");
    expect(body.messageKey).toBe("error.rateLimited");
    // P1-4：`data.code` 是文档承诺的域内细分码，白名单不得吞掉；`issues` 仍须丢弃
    expect(body.data).toEqual({ code: "HEARTBEAT_RATE_LIMITED", retryAfter: 59 });
  });

  it("429 缺 Retry-After → 补 1，且头与 data.retryAfter 一致", async () => {
    const response = jsonResponse(429, { defined: true, code: "RATE_LIMITED", message: "触发限流" });
    const out = await normalizeErrorEnvelope(response, CTX);

    expect(out.status).toBe(429);
    expect(out.headers.get("retry-after")).toBe("1");
    const body = (await out.json()) as Envelope;
    expect(body.data).toEqual({ retryAfter: 1 });
  });

  it("429 有 Retry-After: 59 → 响应头与 data.retryAfter 一致", async () => {
    const response = jsonResponse(
      429,
      { defined: true, code: "RATE_LIMITED", message: "触发限流" },
      { "retry-after": "59" },
    );
    const out = await normalizeErrorEnvelope(response, CTX);

    const body = (await out.json()) as Envelope;
    expect(body.data).toEqual({ retryAfter: 59 });
    expect(out.headers.get("retry-after")).toBe("59");
  });

  it("非法 Retry-After（非数字）回落 1", async () => {
    const response = jsonResponse(
      429,
      { defined: true, code: "RATE_LIMITED", message: "触发限流" },
      { "retry-after": "later" },
    );
    const out = await normalizeErrorEnvelope(response, CTX);

    expect(out.headers.get("retry-after")).toBe("1");
    expect(((await out.json()) as Envelope).data).toEqual({ retryAfter: 1 });
  });

  it("≥400 一律 cache-control: no-store", async () => {
    const response = jsonResponse(
      429,
      { defined: true, code: "RATE_LIMITED" },
      {
        "retry-after": "7",
        "cache-control": "public, max-age=60",
      },
    );
    const out = await normalizeErrorEnvelope(response, CTX);

    expect(out.headers.get("cache-control")).toBe("no-store");
  });

  it("内置码映射：INTERNAL_SERVER_ERROR → EC-906（500）", async () => {
    const response = jsonResponse(500, { defined: false, code: "INTERNAL_SERVER_ERROR" });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(500);
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-906");
    expect(body.messageKey).toBe("error.internalError");
  });

  it("空体（413 插件响应）按状态兜底为 EC-905", async () => {
    const response = new Response(null, { status: 413 });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(413);
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-905");
    expect(body.messageKey).toBe("error.payloadTooLarge");
    expect(body.data).toEqual({ reason: "body_too_large" });
  });

  it("非 JSON 体按状态兜底", async () => {
    const response = new Response("plain text oops", { status: 503 });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(503);
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-901");
  });

  it("未登记码降级 EC-901（503）", async () => {
    const response = jsonResponse(418, { defined: true, code: "TEAPOT-UNKNOWN" });
    const out = await normalizeErrorEnvelope(response, CTX);
    expect(out.status).toBe(503);
    const body = (await out.json()) as Envelope;
    expect(body.code).toBe("EC-901");
  });

  it("message 非 string 归 null", async () => {
    const response = jsonResponse(404, { defined: true, code: "EC-30", message: 42 });
    const out = await normalizeErrorEnvelope(response, CTX);
    const body = (await out.json()) as Envelope;
    expect(body.message).toBeNull();
  });

  it("STATUS_FALLBACK_CODE 覆盖常用状态", () => {
    expect(STATUS_FALLBACK_CODE[413]).toBe("EC-905");
    expect(STATUS_FALLBACK_CODE[401]).toBe("EC-04");
  });

  it("历史符号码：QUOTA_EXCEEDED → EC-22 且保留 422", async () => {
    const response = jsonResponse(422, {
      defined: true,
      code: "QUOTA_EXCEEDED",
      message: "文件数已达配额上限",
    });
    const out = await normalizeErrorEnvelope(response, CTX);
    const body = (await out.json()) as Envelope;
    expect(out.status).toBe(422);
    expect(body.code).toBe("EC-22");
    expect(body.messageKey).toBe("error.ruleQuotaExceeded");
  });

  it("VALIDATION_ERROR 按状态分流：422 → EC-55，400 → EC-54", async () => {
    const field = await normalizeErrorEnvelope(
      jsonResponse(422, { defined: true, code: "VALIDATION_ERROR", message: "字段非法" }),
      CTX,
    );
    expect(field.status).toBe(422);
    expect(((await field.json()) as Envelope).code).toBe("EC-55");

    const generic = await normalizeErrorEnvelope(
      jsonResponse(400, { defined: false, code: "VALIDATION_ERROR", message: "入参非法" }),
      CTX,
    );
    expect(generic.status).toBe(400);
    expect(((await generic.json()) as Envelope).code).toBe("EC-54");
  });

  it("历史符号码：FORBIDDEN_BANNED/STORAGE_UNAVAILABLE 映射到专用码", async () => {
    const banned = await normalizeErrorEnvelope(
      jsonResponse(403, { defined: true, code: "FORBIDDEN_BANNED", message: "账号已封禁" }),
      CTX,
    );
    expect(banned.status).toBe(403);
    expect(((await banned.json()) as Envelope).code).toBe("EC-907");

    const storage = await normalizeErrorEnvelope(
      jsonResponse(503, { defined: true, code: "STORAGE_UNAVAILABLE", message: "存储暂不可用" }),
      CTX,
    );
    expect(storage.status).toBe(503);
    expect(((await storage.json()) as Envelope).code).toBe("EC-908");
  });
});

describe("oversizedBodyResponse", () => {
  const LIMIT = 1024;

  function requestWithLength(value?: string): Request {
    const request = new Request("http://localhost/api/v1/devices/register", { method: "POST" });
    // fetch 的 Request 禁止直接设置 content-length，测试用只读属性覆写模拟已声明长度
    if (value !== undefined) {
      Object.defineProperty(request, "headers", {
        value: new Headers({ "content-length": value }),
      });
    }
    return request;
  }

  it("声明长度超限：读体前直接回 413 EC-905 信封", async () => {
    const out = oversizedBodyResponse(requestWithLength("2048"), CTX, LIMIT);
    expect(out?.status).toBe(413);
    expect(out?.headers.get("x-request-id")).toBe(CTX.requestId);
    const body = (await out?.json()) as Envelope;
    expect(body.code).toBe("EC-905");
    expect(body.messageKey).toBe("error.payloadTooLarge");
    expect(body.data).toEqual({ reason: "body_too_large" });
  });

  it("恰好等于上限放行（交由插件按实际读取判定）", () => {
    expect(oversizedBodyResponse(requestWithLength("1024"), CTX, LIMIT)).toBeNull();
  });

  it("缺长度或长度非法时不拦截", () => {
    expect(oversizedBodyResponse(requestWithLength(), CTX, LIMIT)).toBeNull();
    expect(oversizedBodyResponse(requestWithLength("not-a-number"), CTX, LIMIT)).toBeNull();
  });
});
