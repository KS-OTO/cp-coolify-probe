/**
 * `deviceProof` 规范串与 Ed25519 验签测试（HMAC 见 `hmac.test.ts`）。
 */
import { describe, expect, it } from "bun:test";

import {
  PROOF_PREFIX,
  bodyDigest,
  buildProofString,
  generateDeviceKeyPair,
  signProof,
  verifyDeviceProof,
} from "./proof";

/** 固定 proof 输入 */
const input = {
  method: "POST",
  path: "/api/v1/stats/consent",
  purpose: "stats:consent" as const,
  body: '{"state":"granted"}',
  nonce: "nonce-0123456789abcdef",
  timestamp: "2026-11-20T00:00:00.000Z",
};

describe("规范串", () => {
  it("七行 LF 连接、顺序固定、末尾无换行", () => {
    const message = buildProofString(input);
    const lines = message.split("\n");
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe(PROOF_PREFIX);
    expect(lines[1]).toBe("POST");
    expect(lines[2]).toBe(input.path);
    expect(lines[3]).toBe(input.purpose);
    expect(lines[4]).toBe(bodyDigest(input.body));
    expect(lines[5]).toBe(input.nonce);
    expect(lines[6]).toBe(input.timestamp);
    expect(message.endsWith("\n")).toBe(false);
  });

  it("body/path 任一变化都会改变摘要（防跨端点或跨载荷重放）", () => {
    const base = buildProofString(input);
    expect(buildProofString({ ...input, body: '{"state":"revoked"}' })).not.toBe(base);
    expect(buildProofString({ ...input, path: "/api/v1/other" })).not.toBe(base);
    expect(buildProofString({ ...input, method: "PUT" })).not.toBe(base);
  });

  it("path 必须绝对、method 必须大写", () => {
    expect(() => buildProofString({ ...input, path: "api/v1/x" })).toThrow(/以 \/ 开头/);
    expect(() => buildProofString({ ...input, method: "post" })).toThrow(/大写/);
  });
});

describe("Ed25519 验签", () => {
  it("正确签名通过，篡改任一字节失败", () => {
    const keys = generateDeviceKeyPair();
    const message = buildProofString(input);
    const signature = signProof(keys.privateKey, message);
    expect(verifyDeviceProof(keys.publicKey, message, signature)).toBe(true);
    expect(verifyDeviceProof(keys.publicKey, `${message} `, signature)).toBe(false);
  });

  it("换成另一把公钥失败（设备公钥绑定）", () => {
    const keys = generateDeviceKeyPair();
    const other = generateDeviceKeyPair();
    const message = buildProofString(input);
    const signature = signProof(keys.privateKey, message);
    expect(verifyDeviceProof(other.publicKey, message, signature)).toBe(false);
  });

  it("公钥/签名格式错误返回 false 而非抛错（对外不可区分）", () => {
    expect(verifyDeviceProof("not-base64", "msg", "sig")).toBe(false);
  });
});
