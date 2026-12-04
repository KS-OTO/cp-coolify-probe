/**
 * 信封契约测试（C-01~C-04、C-07、C-08）。
 *
 * 断言的是**外部可观察行为**：响应体形状、状态码、响应头，以及未登记码的降级。
 */
import { describe, expect, it } from "bun:test";

import { requestIdFromEnvelope } from "@/lib/request-context";

import {
  ENVELOPE_KEYS,
  OK_CODE,
  UNKNOWN_CODE_FALLBACK,
  envelopeResponse,
  errorStatus,
  failEnvelope,
  okEnvelope,
  resolveCatalogEntry,
  serverTimestamp,
  validateErrorData,
} from "./envelope";
import { lookupError, lookupReturnableError } from "./errors";

/** 固定上下文，避免测试依赖真实时钟 */
const context = {
  requestId: "0192f0c4-6d1a-7c3e-9b2f-1a2b3c4d5e6f",
  traceId: "9f2c1a7b4d8e4c1b9a6f3e2d1c0b9a87",
  serverTime: "2026-11-20T00:00:00.000Z",
};

describe("成功信封", () => {
  it("顶层只有 7 个字段，且 OK/messageKey/message 恒定", () => {
    const envelope = okEnvelope({ items: [] }, context);
    expect(Object.keys(envelope).toSorted()).toEqual([...ENVELOPE_KEYS].toSorted());
    expect(envelope.code).toBe(OK_CODE);
    expect(envelope.messageKey).toBe("ok");
    expect(envelope.message).toBeNull();
    expect(envelope.serverTime).toBe("2026-11-20T00:00:00.000Z");
    // 信封 body 的 requestId 是跨仓字段形态（`req_` + 26 位 base32，见 defs/id.json）
    expect(envelope.requestId).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(requestIdFromEnvelope(envelope.requestId)).toBe(context.requestId);
    expect(envelope.traceId).toBe(context.traceId);
  });

  it("不得携带 meta（profile 保留位当前未启用）", () => {
    expect(okEnvelope({ any: 1 }, context)).not.toHaveProperty("meta");
  });
});

describe("错误信封与目录", () => {
  it("EC-55 允许 409/422 双状态，调用方显式覆盖", () => {
    const entry = resolveCatalogEntry("EC-55", lookupError);
    expect(errorStatus(entry)).toBe(422);
    expect(errorStatus(entry, 409)).toBe(409);
  });

  it("空号 EC-71 不可作为响应体，降级为 EC-901", () => {
    expect(lookupReturnableError("EC-71")).toBeUndefined();
    const entry = resolveCatalogEntry("EC-71", lookupError);
    expect(entry.code).toBe(UNKNOWN_CODE_FALLBACK);
    expect(entry.httpStatus).toEqual([503]);
  });

  it("端侧本地码 EC-43 即使目录带 503 也降级为 EC-901", () => {
    const entry = resolveCatalogEntry("EC-43", lookupError);
    expect(entry.code).toBe(UNKNOWN_CODE_FALLBACK);
    expect(entry.clientSideOnly).toBe(false);
  });

  it("未登记码降级为 EC-901 而不是 500", () => {
    const entry = resolveCatalogEntry("EC-4242", lookupError);
    expect(entry.code).toBe(UNKNOWN_CODE_FALLBACK);
    expect(errorStatus(entry)).toBe(503);
  });

  it("目录整体损坏（查不到回退码）时返回内建 503 语义", () => {
    const entry = resolveCatalogEntry("EC-55", () => undefined);
    expect(entry).toMatchObject({
      code: UNKNOWN_CODE_FALLBACK,
      name: "SERVICE-UNAVAILABLE",
      httpStatus: [503],
      retryable: true,
      messageKey: "error.serviceUnavailable",
    });
  });

  it("失败信封的 data 只允许 null 或 errorData", () => {
    const entry = resolveCatalogEntry("EC-55", lookupError);
    const envelope = failEnvelope(entry, context, { field: "locale", reason: "unsupported" });
    expect(envelope.code).toBe("EC-55");
    expect(envelope.message).toBeNull();
    expect(envelope.data).toEqual({ field: "locale", reason: "unsupported" });
    expect(failEnvelope(entry, context).data).toBeNull();
  });
});

describe("HTTP 响应", () => {
  it("错误响应带 no-store、x-request-id 与 retry-after", () => {
    const entry = resolveCatalogEntry("EC-05", lookupError);
    const response = envelopeResponse(failEnvelope(entry, context, { retryAfter: 42 }), 429);
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBe(context.requestId);
    expect(response.headers.get("retry-after")).toBe("42");
  });

  it("成功响应不写 retry-after", () => {
    const response = envelopeResponse(okEnvelope({ ok: true }, context), 200);
    expect(response.headers.get("retry-after")).toBeNull();
  });
});

describe("errorData 互斥约束", () => {
  it("field 与 fields 不得同时出现", () => {
    expect(validateErrorData({ field: "a", fields: [{ field: "b", reason: "x" }] })).toBe("field 与 fields 互斥");
  });

  it("retryAfter 必须是 0~604800 的整数", () => {
    expect(validateErrorData({ retryAfter: -1 })).toBe("retryAfter 必须是 0~604800 的整数");
    expect(validateErrorData({ retryAfter: 1.5 })).toBe("retryAfter 必须是 0~604800 的整数");
    expect(validateErrorData({ retryAfter: false as unknown as number })).toBe("retryAfter 必须是 0~604800 的整数");
    expect(validateErrorData({ retryAfter: 60 })).toBeNull();
  });

  it("fields 不得为空数组", () => {
    expect(validateErrorData({ fields: [] })).toBe("fields 不得为空数组");
  });

  it("服务端时间戳按 RFC 3339 UTC 毫秒输出", () => {
    expect(serverTimestamp(new Date("2026-01-02T03:04:05.006Z"))).toBe("2026-01-02T03:04:05.006Z");
  });
});
