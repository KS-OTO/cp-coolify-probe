import "server-only";
import { createAesGcmCodec } from "@/lib/crypto/aes-gcm";

/** 存储凭据密文域配置（v1 带 AAD；独立密钥可回退邮件主密钥） */
const STORAGE_SECRET_CONFIG = {
  keyEnvNames: ["STORAGE_CREDENTIALS_KEY", "EMAIL_CREDENTIALS_KEY"],
  aadVersion: "v1",
  legacyVersion: "v1",
  contextRequired: true,
  label: "storage secret",
} as const;

const codec = createAesGcmCodec(STORAGE_SECRET_CONFIG, "storage-backend:");

/** 加密存储后端密钥；context 必须为 `storageSecretContext(id)`。 */
export const encryptStorageSecret = codec.encrypt;

/** 解密存储后端密钥；context 必须与写入时一致。 */
export const decryptStorageSecret = codec.decrypt;

/** 存储后端密钥的 AAD（记录级绑定，唯一构造点）。 */
export const storageSecretContext = codec.context;
