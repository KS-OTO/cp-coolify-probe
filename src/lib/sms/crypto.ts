import "server-only";
import { createAesGcmCodec } from "@/lib/crypto/aes-gcm";

/** 短信凭据密文域配置（v1 带 AAD；与邮件共用主密钥回退） */
const SMS_SECRET_CONFIG = {
  keyEnvNames: ["SMS_CREDENTIALS_KEY", "EMAIL_CREDENTIALS_KEY"],
  aadVersion: "v1",
  legacyVersion: "v1",
  contextRequired: true,
  label: "sms secret",
} as const;

const codec = createAesGcmCodec(SMS_SECRET_CONFIG, "sms-provider:");

/**
 * 加密短信通道密钥；context 必填（绑定记录与字段）。
 */
export const encryptSmsSecret = codec.encrypt;

/** 解密短信通道密钥；context 必须与写入时一致。 */
export const decryptSmsSecret = codec.decrypt;

/** 短信通道密钥的 AAD（记录级绑定，唯一构造点）。 */
export const smsSecretContext = codec.context;
