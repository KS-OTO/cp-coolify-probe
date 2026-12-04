/**
 * P0-08 验收：principal 声明选择 + traceId/requestId 端到端（envelope → 响应头）。
 */
import { describe, expect, it } from "bun:test";

import { unmatchedRouteResponse } from "@/lib/http/contract-response";
import {
  REQUEST_ID_HEADER,
  TRACE_ID_HEADER,
  requestIdFromEnvelope,
  resolveRequestId,
  resolveTraceId,
} from "@/lib/request-context";

const UUID_V7 = "0192f0c4-6d1a-7c3e-9b2f-1a2b3c4d5e6f";
const TRACE_HEX = "9f2c1a7b4d8e4c1b9a6f3e2d1c0b9a87";
const UUID_V7_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("请求 ID / traceId 端到端", () => {
  it("真实 404 路径：响应头 x-request-id 为 UUIDv7，body requestId 解码后与头部逐字相等", async () => {
    const headers = new Headers({
      [REQUEST_ID_HEADER]: UUID_V7,
      [TRACE_ID_HEADER]: TRACE_HEX,
    });
    const requestId = resolveRequestId(headers);
    const traceId = resolveTraceId(headers);
    const response = unmatchedRouteResponse({ requestId, traceId });
    const body = (await response.json()) as { requestId: string; traceId: string };

    const headerId = response.headers.get(REQUEST_ID_HEADER) ?? "";
    expect(headerId).toMatch(UUID_V7_PATTERN);
    expect(headerId).toBe(requestId);
    expect(body.requestId).toMatch(/^req_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(requestIdFromEnvelope(body.requestId)).toBe(headerId);
    expect(body.traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it("缺失受控头时服务端生成的 ID 满足相同形态与映射", () => {
    const requestId = resolveRequestId(new Headers());
    const traceId = resolveTraceId(new Headers({ [REQUEST_ID_HEADER]: requestId }));
    expect(requestId).toMatch(UUID_V7_PATTERN);
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(traceId).toBe(requestId.replaceAll("-", ""));
  });
});
