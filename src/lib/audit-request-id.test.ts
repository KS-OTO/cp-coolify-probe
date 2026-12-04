/**
 * 审计请求 ID 解析单测：合法 x-request-id 透传、缺失/非法兜底 randomUUID。
 */
import { describe, expect, it } from "bun:test";

import { AUDIT_REQUEST_ID_HEADER, resolveAuditRequestId } from "./audit-request-id";

const VALID = "3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe("resolveAuditRequestId", () => {
  it("透传合法 x-request-id（小写归一）", () => {
    const headers = new Headers({ [AUDIT_REQUEST_ID_HEADER]: VALID.toUpperCase() });
    expect(resolveAuditRequestId(headers)).toBe(VALID);
  });

  it("头缺失 → 生成新 UUID", () => {
    expect(resolveAuditRequestId(new Headers())).toMatch(UUID_PATTERN);
  });

  it("headers 缺失 → 生成新 UUID", () => {
    expect(resolveAuditRequestId()).toMatch(UUID_PATTERN);
  });

  it("非 UUID 头（网关序列号）→ 兜底生成新 UUID", () => {
    const headers = new Headers({ [AUDIT_REQUEST_ID_HEADER]: "req-12345" });
    expect(resolveAuditRequestId(headers)).toMatch(UUID_PATTERN);
  });

  it("空白头 → 兜底生成新 UUID", () => {
    const headers = new Headers({ [AUDIT_REQUEST_ID_HEADER]: "   " });
    expect(resolveAuditRequestId(headers)).toMatch(UUID_PATTERN);
  });
});
