/**
 * `deviceProof` 稳定 body 序列化（键序固定、缺失字段补 null）。
 *
 * 端侧必须按同一序列化签名；拆出本文件是为了让 procedures 保持 ≤500 行门禁。
 */

/** 登记 proof body */
export function canonicalRegisterBody(input: {
  platform: string;
  appVersion?: string | undefined;
  deviceName?: string | undefined;
  publicKey: string;
}): string {
  return JSON.stringify({
    platform: input.platform,
    appVersion: input.appVersion ?? null,
    deviceName: input.deviceName ?? null,
    publicKey: input.publicKey,
  });
}

/** 轮换 proof body */
export function canonicalRenewBody(input: { newPublicKey?: string | undefined }): string {
  return JSON.stringify({ newPublicKey: input.newPublicKey ?? null });
}

/** 同意写入 proof body（#63 的 CP 7 行口径） */
export function canonicalConsentBody(input: {
  granted: boolean;
  policyVersion: string;
  consentVersion: string;
}): string {
  return JSON.stringify({
    consentVersion: input.consentVersion,
    granted: input.granted,
    policyVersion: input.policyVersion,
  });
}
