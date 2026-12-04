import "server-only";

/**
 * AES-256-GCM 凭据加解密公共实现（邮件 / 短信 / 对象存储共用）。
 *
 * 统一处理：主密钥环境变量回退、32 字节校验、版本化载荷、可选 AAD 绑定，
 * 避免三份近似实现漂移。
 */

/** 凭据域配置 */
export interface AesGcmSecretConfig {
  /** 主密钥 env 名（按顺序取第一个存在的值） */
  keyEnvNames: readonly string[];
  /** 带 AAD 的密文版本 */
  aadVersion: string;
  /** 无 AAD 的历史密文版本（缺省与 aadVersion 相同） */
  legacyVersion?: string;
  /** 是否强制要求 context/AAD */
  contextRequired?: boolean;
  /** 解析错误文案前缀（如 email/sms/storage secret） */
  label: string;
}

/**
 * 读取并校验 32 字节 AES-GCM 主密钥。
 *
 * @param envNames - 候选 env 名（按优先级）
 * @returns CryptoKey
 * @throws Error 密钥缺失或长度不符
 */
async function resolveKey(envNames: readonly string[]): Promise<CryptoKey> {
  const encodedKey = envNames.map((name) => process.env[name]).find(Boolean);
  if (!encodedKey) throw new Error(`${envNames[0]} is not set`);
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) throw new Error(`${envNames[0]} must decode to 32 bytes`);
  return crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/**
 * 加密敏感字段。
 *
 * @param plaintext - 明文
 * @param context - AAD（contextRequired 时必填）
 * @param config - 凭据域配置
 * @returns 版本化密文
 */
export async function encryptAesGcmSecret(
  plaintext: string,
  context: string | undefined,
  config: AesGcmSecretConfig,
): Promise<string> {
  if (config.contextRequired && !context) {
    throw new Error(`Unsupported ${config.label} payload`);
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      ...(context ? { additionalData: new TextEncoder().encode(context) } : {}),
    },
    await resolveKey(config.keyEnvNames),
    new TextEncoder().encode(plaintext),
  );
  const version = context ? config.aadVersion : (config.legacyVersion ?? config.aadVersion);
  return `${version}.${Buffer.from(iv).toString("base64url")}.${Buffer.from(ciphertext).toString("base64url")}`;
}

/**
 * 解密敏感字段。
 *
 * @param payload - 版本化密文
 * @param context - AAD（必须与写入一致）
 * @param config - 凭据域配置
 * @returns 明文
 * @throws Error 载荷格式不支持 / 密钥缺失 / AAD 不匹配
 */
export async function decryptAesGcmSecret(
  payload: string,
  context: string | undefined,
  config: AesGcmSecretConfig,
): Promise<string> {
  const legacyVersion = config.legacyVersion ?? config.aadVersion;
  const [version, encodedIv, encodedCiphertext] = payload.split(".");
  if (
    !encodedIv ||
    !encodedCiphertext ||
    (version !== config.aadVersion && version !== legacyVersion)
  ) {
    throw new Error(`Unsupported ${config.label} payload`);
  }
  if (version === config.aadVersion && !context) {
    throw new Error(`Unsupported ${config.label} payload`);
  }
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: new Uint8Array(Buffer.from(encodedIv, "base64url")),
      ...(version === config.aadVersion && context
        ? { additionalData: new TextEncoder().encode(context) }
        : {}),
    },
    await resolveKey(config.keyEnvNames),
    new Uint8Array(Buffer.from(encodedCiphertext, "base64url")),
  );
  return new TextDecoder().decode(plaintext);
}

/** 凭据域 codec（加密/解密/AAD 构造） */
export interface AesGcmCodec {
  encrypt: (plaintext: string, context: string) => Promise<string>;
  decrypt: (payload: string, context: string) => Promise<string>;
  context: (recordId: string) => string;
}

/**
 * 由域配置构造 codec，消除各域近似的三函数壳。
 *
 * @param config - 凭据域配置
 * @param contextPrefix - AAD 前缀（如 `sms-provider:`）
 * @returns codec
 */
export function createAesGcmCodec(config: AesGcmSecretConfig, contextPrefix: string): AesGcmCodec {
  return {
    encrypt: (plaintext, context) => encryptAesGcmSecret(plaintext, context, config),
    decrypt: (payload, context) => decryptAesGcmSecret(payload, context, config),
    context: (recordId) => `${contextPrefix}${recordId}:secret`,
  };
}
