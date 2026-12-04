import "server-only";
import { decryptAesGcmSecret, encryptAesGcmSecret } from "@/lib/crypto/aes-gcm";

/** 邮件凭据密文域配置（v2=AAD，v1=历史无 AAD） */
const EMAIL_SECRET_CONFIG = {
  keyEnvNames: ["EMAIL_CREDENTIALS_KEY"],
  aadVersion: "v2",
  legacyVersion: "v1",
  label: "email secret",
} as const;

export type EncryptEmailSecret = (plaintext: string, context?: string) => Promise<string>;

/**
 * 使用 AES-256-GCM 加密邮件服务敏感字段；context 存在时绑定记录与字段。
 *
 * @param plaintext - 明文
 * @param context - AAD（可选）
 * @returns 版本化密文
 */
export async function encryptEmailSecret(plaintext: string, context?: string): Promise<string> {
  return encryptAesGcmSecret(plaintext, context, EMAIL_SECRET_CONFIG);
}

/**
 * 解密带版本号的邮件服务敏感字段；v2 要求提供与写入相同的 context。
 *
 * @param payload - 版本化密文
 * @param context - AAD（v2 必填）
 * @returns 明文
 */
export async function decryptEmailSecret(payload: string, context?: string): Promise<string> {
  return decryptAesGcmSecret(payload, context, EMAIL_SECRET_CONFIG);
}
