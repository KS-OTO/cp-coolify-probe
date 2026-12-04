import { ORPCError } from "@orpc/server";

/**
 * `deviceProof` 验签单测（C-13）。
 *
 * 真实 Ed25519（`@/lib/contract/proof` 纯函数），覆盖签名/时间窗/nonce 三段顺序，
 * 以及「无效签名不得消耗 nonce」这条防占位约束。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { buildProofString, generateDeviceKeyPair, signProof } from "@/lib/contract/proof";

import { DEVICE_ERROR_CODES } from "./contracts";
import { assertProof, PROOF_CLOCK_SKEW_MS, resetProofNonces } from "./device-proof";

const KEY = generateDeviceKeyPair();
const PATH = "/api/v1/stats/consent";
const BODY = '{"consentVersion":"cv_1","granted":true,"policyVersion":"rev_1"}';

beforeEach(() => {
  resetProofNonces();
});

/** 构造一份可验签通过的 proof */
function proof(overrides: { nonce?: string; timestamp?: string; privateKey?: string } = {}) {
  const nonce = overrides.nonce ?? crypto.randomUUID();
  const timestamp = overrides.timestamp ?? String(Math.floor(Date.now() / 1000));
  const message = buildProofString({
    method: "PUT",
    path: PATH,
    purpose: "stats:consent",
    body: BODY,
    nonce,
    timestamp,
  });
  return {
    nonce,
    timestamp,
    signature: signProof(overrides.privateKey ?? KEY.privateKey, message),
  };
}

/** 合规入参（可覆盖任意字段） */
function guard(overrides: Partial<Parameters<typeof assertProof>[0]> = {}) {
  return {
    method: "PUT",
    path: PATH,
    purpose: "stats:consent" as const,
    body: BODY,
    publicKeySpki: KEY.publicKey,
    proof: proof(),
    invalidCode: DEVICE_ERROR_CODES.proofInvalid,
    ...overrides,
  };
}

/** 捕获抛出的错误码 */
function codeOf(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof ORPCError ? error.code : "NOT_ORPC_ERROR";
  }
}

describe("assertProof", () => {
  it("合规签名放行", () => {
    expect(codeOf(() => assertProof(guard()))).toBeNull();
  });

  it("签名不符 → 指定错误码（同意场景 EC-59）", () => {
    expect(codeOf(() => assertProof(guard({ publicKeySpki: generateDeviceKeyPair().publicKey })))).toBe("EC-59");
  });

  it("时间戳超出 ±300s（含未来时间） -> EC-04", () => {
    const stale = String(Math.floor(Date.now() / 1000) - PROOF_CLOCK_SKEW_MS / 1000 - 60);
    expect(codeOf(() => assertProof(guard({ proof: proof({ timestamp: stale }) })))).toBe("EC-04");
  });

  it("时间戳不可解析 -> EC-04", () => {
    expect(codeOf(() => assertProof(guard({ proof: proof({ timestamp: "not-a-time" }) })))).toBe("EC-04");
  });

  it("同 nonce 二次使用 -> EC-98（重放）", () => {
    const signed = proof();
    assertProof(guard({ proof: signed }));
    expect(codeOf(() => assertProof(guard({ proof: signed })))).toBe("EC-98");
  });

  it("无效签名不消耗 nonce：换正确签名仍可通过", () => {
    const signed = proof();
    expect(codeOf(() => assertProof(guard({ proof: { ...signed, signature: "A".repeat(64) } })))).toBe("EC-59");
    expect(codeOf(() => assertProof(guard({ proof: signed })))).toBeNull();
  });

  it("桶键含 purpose：同名 nonce 在另一用途下各自计数", () => {
    const signed = proof();
    assertProof(guard({ proof: signed }));
    // 签名绑定 purpose，另一用途必须重新签名（此处只为验证 nonce 桶键分段）
    const otherPurpose = buildProofString({
      method: "PUT",
      path: PATH,
      purpose: "devices:renew",
      body: BODY,
      nonce: signed.nonce,
      timestamp: signed.timestamp,
    });
    const reusedNonce = {
      nonce: signed.nonce,
      timestamp: signed.timestamp,
      signature: signProof(KEY.privateKey, otherPurpose),
    };
    expect(codeOf(() => assertProof(guard({ purpose: "devices:renew", proof: reusedNonce })))).toBeNull();
  });
});
