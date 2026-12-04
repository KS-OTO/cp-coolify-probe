/**
 * 邮件 E2E 密文工具（从 email-harness 拆出，降低单文件复杂度）。
 *
 * @remarks 密文格式镜像 `src/lib/email/crypto.ts`（v2 AAD / v1 legacy）——上游格式变化会在此红掉。
 */
/** 与 src/lib/email/crypto.ts 镜像的 AES-256-GCM（v2 AAD / v1 legacy）。 */
async function keyMaterial(): Promise<CryptoKey> {
  const key = Buffer.from(process.env.EMAIL_CREDENTIALS_KEY ?? "", "base64");
  if (key.length !== 32) throw new Error("EMAIL_CREDENTIALS_KEY must decode to 32 bytes");
  return crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** 测试侧加密（provider 口令入库用，v2 AAD 与生产 writer 同格式）。 */
export async function encryptEmailPayload(plaintext: string, context: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(context) },
    await keyMaterial(),
    new TextEncoder().encode(plaintext),
  );
  const enc = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
  return `v2.${enc(iv)}.${enc(new Uint8Array(ciphertext))}`;
}

/** 测试侧解密（v1 legacy 无 AAD / v2 AAD）。 */
export async function decryptEmailPayload(payload: string, context: string): Promise<string> {
  const [version, encodedIv, encodedCiphertext] = payload.split(".");
  if (!encodedIv || !encodedCiphertext)
    throw new Error(`Unsupported email secret payload: ${version}`);
  const fromB64 = (value: string) => new Uint8Array(Buffer.from(value, "base64url"));
  const plaintext = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromB64(encodedIv),
      ...(version === "v2" ? { additionalData: new TextEncoder().encode(context) } : {}),
    },
    await keyMaterial(),
    fromB64(encodedCiphertext),
  );
  return new TextDecoder().decode(plaintext);
}

/** provider 口令加密上下文（与 @/data/email createEmailProvider 同格式） */
export function emailProviderPasswordContext(providerId: string): string {
  return `email-provider:${providerId}:password`;
}

/** auth_email_events 收件人/变量解密上下文（与 @/data/email insertAuthEmailEvent 同格式） */
export function authEmailRecipientContext(eventId: string): string {
  return `auth-email-event:${eventId}:recipient`;
}

/** @see authEmailRecipientContext */
export function authEmailVariablesContext(eventId: string): string {
  return `auth-email-event:${eventId}:variables`;
}
