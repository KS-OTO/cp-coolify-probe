/**
 * `deviceProof` 验签（契约 C-13）。
 *
 * 规范串（严格 LF，无 CRLF，字段顺序固定）：
 * ```
 * CP-DEVPROOF-v1
 * <METHOD>
 * <PATH>
 * <purpose>
 * <SHA256(body) hex>
 * <nonce>
 * <timestamp>
 * ```
 * 设计要点（均来自 `#47` 辩论结论）：
 * - **域分离前缀**：同一把设备私钥还要签别的东西时，前缀保证签名不能跨用途重放；
 * - **绑 METHOD + PATH**：否则同一签名可被搬到另一个端点；
 * - **绑 body 摘要**：允许中间件在不重读流的情况下校验；
 * - `purpose` 是枚举而非自由文本，避免「签了一个空串」式的实现歧义；
 * - `timestamp` / `nonce` 由调用方决定是否校验（API-79 离线场景豁免，见 §7.8）。
 *
 * @remarks 零外部依赖（`node:crypto`），`bun test` 可直接运行。
 */

import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";

/** 允许的 proof 用途（新增需同步 §7.11 C-13） */
export type ProofPurpose =
  | "diagnostics:bundle"
  | "join:activate"
  | "stats:consent"
  | "devices:register"
  | "devices:renew"
  /** 自救恢复（API-61 `resume`，凭 `resumeCode` + 私钥证明） */
  | "devices:resume"
  /** 主控管理成员设备（API-61 `remove`/`suspend`/`resume`/`leave`，`#63` 2026-11-21 APP 定：统一用该用途，取代早期「三套签名原文」） */
  | "devices:manage";

/** 规范串输入 */
export interface ProofInput {
  /** HTTP 方法（大写） */
  method: string;
  /** 请求路径（含查询串之前的部分，必须以 `/` 开头） */
  path: string;
  /** 用途枚举 */
  purpose: ProofPurpose;
  /** 请求体原始字节（空体用空串） */
  body: string | Uint8Array;
  /** 防重放随机串（16~64 字符） */
  nonce: string;
  /** 客户端时间戳（RFC 3339 或毫秒整数，由调用方决定口径） */
  timestamp: string;
}

/** 域分离前缀 */
export const PROOF_PREFIX = "CP-DEVPROOF-v1";

/**
 * 计算请求体摘要（hex 小写）。
 *
 * @param body - 请求体
 * @returns SHA-256 hex
 */
export function bodyDigest(body: string | Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

/**
 * 构造待签规范串。
 *
 * @param input - proof 输入
 * @returns UTF-8 规范串（LF 连接，末尾无换行）
 */
export function buildProofString(input: ProofInput): string {
  if (!input.path.startsWith("/")) {
    throw new Error("path 必须以 / 开头（禁止绝对 URI，避免签名串歧义）");
  }
  const method = input.method.toUpperCase();
  if (method !== input.method) {
    throw new Error("method 必须大写");
  }
  return [
    PROOF_PREFIX,
    method,
    input.path,
    input.purpose,
    bodyDigest(input.body),
    input.nonce,
    input.timestamp,
  ].join("\n");
}

/**
 * 校验 Ed25519 签名。
 *
 * @param publicKeySpkiBase64 - 设备公钥（SPKI DER 的 base64）
 * @param message - 待验规范串
 * @param signatureBase64 - 签名（base64）
 * @returns 是否通过
 */
export function verifyDeviceProof(
  publicKeySpkiBase64: string,
  message: string,
  signatureBase64: string,
): boolean {
  try {
    const key = {
      key: Buffer.from(publicKeySpkiBase64, "base64"),
      format: "der" as const,
      type: "spki" as const,
    };
    return verify(null, Buffer.from(message, "utf8"), key, Buffer.from(signatureBase64, "base64"));
  } catch {
    // 公钥格式错误与验签失败对外不可区分（避免探测设备公钥是否合法）
    return false;
  }
}

/**
 * 生成 Ed25519 密钥对（测试夹具与端侧注册示例用）。
 *
 * @returns SPKI 公钥与 PKCS8 私钥（均为 base64）
 */
export function generateDeviceKeyPair(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
  };
}

/**
 * 用私钥签名（测试与端侧参考实现用）。
 *
 * @param privateKeyPkcs8Base64 - PKCS8 私钥（base64）
 * @param message - 待签规范串
 * @returns 签名（base64）
 */
export function signProof(privateKeyPkcs8Base64: string, message: string): string {
  const key = {
    key: Buffer.from(privateKeyPkcs8Base64, "base64"),
    format: "der" as const,
    type: "pkcs8" as const,
  };
  return sign(null, Buffer.from(message, "utf8"), key).toString("base64");
}
