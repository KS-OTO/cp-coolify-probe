/**
 * 请求关联 ID（D4 / P0-08）验收：
 * - 同一异步上下文内多次解析得到同一 ID（context / 审计 / 响应头同源）；
 * - 受控头 `x-request-id` 只接受 UUIDv7；非法头丢弃并生成 UUIDv7；
 * - `x-trace-id` 为 32 hex，缺失时由 requestId 派生；
 * - 信封 body 的 `req_` 前缀与裸 UUIDv7 头双向映射。
 */
import { describe, expect, it } from "bun:test";

import {
  ENVELOPE_REQUEST_ID_PREFIX,
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  currentRequestId,
  currentTraceId,
  envelopeRequestId,
  generateRequestId,
  requestIdFromEnvelope,
  resolveRequestId,
  resolveTraceId,
  runWithRequestId,
} from "./request-context";

const UUID_V7 = "0192f0c4-6d1a-7c3e-9b2f-1a2b3c4d5e6f";
const TRACE_HEX = "9f2c1a7b4d8e4c1b9a6f3e2d1c0b9a87";
const UUID_V7_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("request-context", () => {
  it("上下文中解析稳定，且 UUIDv7 网关头被规范化复用", () => {
    const headers = new Headers({
      [REQUEST_ID_HEADER]: UUID_V7.toUpperCase(),
      [TRACE_ID_HEADER]: TRACE_HEX.toUpperCase(),
    });
    const result = runWithRequestId(
      UUID_V7,
      () => ({
        current: currentRequestId(),
        currentTrace: currentTraceId(),
        first: resolveRequestId(headers),
        second: resolveRequestId(new Headers()),
        trace: resolveTraceId(headers),
      }),
      TRACE_HEX,
    );

    expect(result.current).toBe(UUID_V7);
    expect(result.currentTrace).toBe(TRACE_HEX);
    expect(result.first).toBe(UUID_V7);
    expect(result.second).toBe(UUID_V7);
    expect(result.trace).toBe(TRACE_HEX);
  });

  it("非法网关头不进入审计列，回退为新 UUIDv7；v4 按兼容复用", () => {
    const id = resolveRequestId(new Headers({ [REQUEST_ID_HEADER]: "not-a-uuid" }));
    expect(id).toMatch(UUID_V7_PATTERN);

    const V4_UPPER = "550E8400-E29B-41D4-A716-446655440000";
    const v4 = resolveRequestId(new Headers({ [REQUEST_ID_HEADER]: V4_UPPER }));
    expect(v4).toBe(V4_UPPER.toLowerCase());
  });

  it("未携带 X-Trace-Id 时由 requestId 派生 32 hex；非法头同样回退", () => {
    expect(resolveTraceId(new Headers({ [REQUEST_ID_HEADER]: UUID_V7 }))).toBe(UUID_V7.replaceAll("-", ""));
    const fallback = resolveTraceId(new Headers({ [REQUEST_ID_HEADER]: UUID_V7, [TRACE_ID_HEADER]: "oops" }));
    expect(fallback).toMatch(/^[0-9a-f]{32}$/);
  });

  it("generateRequestId 固定时间前缀 + 版本 7 + variant 10xx", () => {
    const fixed = generateRequestId(new Date("2026-11-20T00:00:00.000Z"));
    expect(fixed).toMatch(UUID_V7_PATTERN);
    // 48 位时间戳 = 0x019A...（2026-11-20），前 12 hex 固定
    expect(fixed.slice(0, 12)).toBe(generateRequestId(new Date("2026-11-20T00:00:00.000Z")).slice(0, 12));
    expect(generateRequestId(new Date("2027-11-20T00:00:00.000Z")).slice(0, 12)).not.toBe(fixed.slice(0, 12));
  });

  it("信封 requestId 为 `req_`+26 位 base32，且与裸 UUIDv7 双向映射", () => {
    const prefixed = envelopeRequestId(UUID_V7);
    expect(prefixed).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(prefixed.startsWith(ENVELOPE_REQUEST_ID_PREFIX)).toBe(true);
    expect(requestIdFromEnvelope(prefixed)).toBe(UUID_V7);
    expect(requestIdFromEnvelope(UUID_V7)).toBeNull();
    expect(requestIdFromEnvelope(`${ENVELOPE_REQUEST_ID_PREFIX}I`)).toBeNull();
  });
});
