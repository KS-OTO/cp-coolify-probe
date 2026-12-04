/**
 * 契约闸门（P1-03）：`X-API-Version` 与 principal 失败的响应映射。
 *
 * 断言来源：`docs/requirements/app-v2-api-integration-plan.md` C-05/C-11/C-15
 * 与 APP `00_API需求总则.md:121`（v2.0 客户端固定发送 `X-API-Version: 2`）。
 */
import { describe, expect, it } from "bun:test";

import type { Envelope, EnvelopeContext, ErrorData } from "@/lib/contract/envelope";
import { PrincipalAuthError } from "@/server/auth/principal";

import {
  API_VERSION_HEADER,
  ContractGateError,
  CONTRACT_FIELD_MISSING_CODE,
  DEVICE_NOT_FOUND_CODE,
  UNAUTHENTICATED_CODE,
  assertApiVersion,
  contractGateResponse,
  gateResponseFor,
  principalAuthResponse,
} from "./envelope";

const CONTEXT: EnvelopeContext = {
  requestId: "0192f0c4-6d1a-7c3e-9b2f-1a2b3c4d5e6f",
  traceId: "a".repeat(32),
  serverTime: new Date("2026-11-20T00:00:00.000Z"),
};

/** 读取响应信封 body */
async function readEnvelope(response: Response): Promise<Envelope> {
  return (await response.json()) as Envelope;
}

describe("assertApiVersion（C-05）", () => {
  it("缺失 → ContractGateError(missing)", () => {
    const error = (() => {
      try {
        assertApiVersion(new Headers());
        return null;
      } catch (caught) {
        return caught as ContractGateError;
      }
    })();
    expect(error).toBeInstanceOf(ContractGateError);
    expect(error?.failure).toBe("missing");
    expect(error?.received).toBeNull();
  });

  it("空串视同缺失；非 2 → mismatch 并记录原值", () => {
    expect(() => assertApiVersion(new Headers({ [API_VERSION_HEADER]: "  " }))).toThrow(ContractGateError);
    const mismatch = (() => {
      try {
        assertApiVersion(new Headers({ [API_VERSION_HEADER]: "1" }));
        return null;
      } catch (caught) {
        return caught as ContractGateError;
      }
    })();
    expect(mismatch?.failure).toBe("mismatch");
    expect(mismatch?.received).toBe("1");
  });

  it("2（含首尾空白）通过", () => {
    expect(() => assertApiVersion(new Headers({ [API_VERSION_HEADER]: "2" }))).not.toThrow();
    expect(() => assertApiVersion(new Headers({ [API_VERSION_HEADER]: " 2 " }))).not.toThrow();
  });
});

describe("contractGateResponse（400 EC-54）", () => {
  it("缺失 → 400 + code EC-54 + fields[0]=X-API-Version(missing)", async () => {
    const response = contractGateResponse(new ContractGateError("missing", null), CONTEXT);
    expect(response.status).toBe(400);
    const envelope = await readEnvelope(response);
    expect(envelope.code).toBe(CONTRACT_FIELD_MISSING_CODE);
    const data = envelope.data as ErrorData;
    expect(data.fields?.[0]).toEqual({ field: API_VERSION_HEADER, reason: "missing" });
    expect(envelope.requestId).toMatch(/^req_/);
    expect(new Date(envelope.serverTime).toISOString()).toBe("2026-11-20T00:00:00.000Z");
    expect(response.headers.get("x-request-id")).toBe(CONTEXT.requestId);
  });

  it("不匹配 → reason=unsupported_version", async () => {
    const response = contractGateResponse(new ContractGateError("mismatch", "3"), CONTEXT);
    const data = (await readEnvelope(response)).data as ErrorData;
    expect(data.reason).toBe("unsupported_version");
    expect(data.fields?.[0]?.reason).toBe("mismatch");
  });
});

describe("principalAuthResponse（C-11 / C-15）", () => {
  it("unauthenticated → 401 EC-04，无 hint 时不带 data.hint", async () => {
    const response = principalAuthResponse(new PrincipalAuthError("unauthenticated"), CONTEXT);
    expect(response.status).toBe(401);
    const envelope = await readEnvelope(response);
    expect(envelope.code).toBe(UNAUTHENTICATED_CODE);
    expect((envelope.data as ErrorData | null)?.hint).toBeUndefined();
  });

  it("unauthenticated + hint=device_required（C-11 双凭证缺设备令牌）", async () => {
    const response = principalAuthResponse(
      new PrincipalAuthError("unauthenticated", { hint: "device_required" }),
      CONTEXT,
    );
    const data = (await readEnvelope(response)).data as ErrorData;
    expect(data.hint).toBe("device_required");
  });

  it("device-state → 401 EC-04 + hint=deviceState（AP-29）", async () => {
    const response = principalAuthResponse(new PrincipalAuthError("device-state", { hint: "deviceState" }), CONTEXT);
    expect(response.status).toBe(401);
    const envelope = await readEnvelope(response);
    expect(envelope.code).toBe(UNAUTHENTICATED_CODE);
    expect((envelope.data as ErrorData).hint).toBe("deviceState");
  });

  it("store-timeout → 401 EC-04 + retryAfter 写入 body 与 Retry-After 头", async () => {
    const response = principalAuthResponse(new PrincipalAuthError("store-timeout", { retryAfter: 1 }), CONTEXT);
    expect(response.status).toBe(401);
    const data = (await readEnvelope(response)).data as ErrorData;
    expect(data.retryAfter).toBe(1);
    expect(response.headers.get("retry-after")).toBe("1");
  });

  it("device-not-found → 404 EC-30，无 hint（与不存在逐字节同响应）", async () => {
    const response = principalAuthResponse(new PrincipalAuthError("device-not-found"), CONTEXT);
    expect(response.status).toBe(404);
    const envelope = await readEnvelope(response);
    expect(envelope.code).toBe(DEVICE_NOT_FOUND_CODE);
    expect(envelope.data as ErrorData | null).toBeNull();
  });
});

describe("gateResponseFor", () => {
  it("识别两类闸门异常；其他异常返回 null（由上层 500 兜底）", () => {
    expect(gateResponseFor(new ContractGateError("missing", null), CONTEXT)?.status).toBe(400);
    expect(gateResponseFor(new PrincipalAuthError("device-not-found"), CONTEXT)?.status).toBe(404);
    expect(gateResponseFor(new Error("boom"), CONTEXT)).toBeNull();
  });
});
