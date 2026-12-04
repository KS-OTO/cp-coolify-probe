import { describe, expect, it } from "bun:test";

import { canonicalConsentBody, canonicalRegisterBody, canonicalRenewBody } from "./canonical-bodies";

describe("deviceProof canonical bodies", () => {
  it("登记：固定键序并补 null", () => {
    expect(
      canonicalRegisterBody({
        platform: "android",
        publicKey: "pk",
      }),
    ).toBe('{"platform":"android","appVersion":null,"deviceName":null,"publicKey":"pk"}');
  });

  it("轮换：缺失新公钥补 null", () => {
    expect(canonicalRenewBody({})).toBe('{"newPublicKey":null}');
  });

  it("同意：键序 consentVersion/granted/policyVersion", () => {
    expect(canonicalConsentBody({ granted: true, policyVersion: "p1", consentVersion: "c1" })).toBe(
      '{"consentVersion":"c1","granted":true,"policyVersion":"p1"}',
    );
  });
});
