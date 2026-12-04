/**
 * 不透明分页游标（契约 C-05）。
 *
 * 游标只对服务端有意义：`base64url(iv || tag || ciphertext)`，AES-256-GCM 加密，
 * 端侧不得解析。这样做的原因：
 * - 明文游标（如 `2026-11-19T10:00:00Z|id`）会把内部排序键与写入节律暴露给客户端；
 * - 明文游标可被改写，一旦实现里做了 `WHERE (updated_at,id) > (?,?)` 的朴素比较，
 *   就等于允许客户端跳读任意区间（越权取数的经典入口）。
 *
 * @remarks
 * - 密钥由 `CURSOR_SECRET` 提供；轮换密钥会让旧游标失效 → `422 EC-55`（契约 C-05 验收）。
 * - 本模块零外部依赖（仅 `node:crypto`），可直接 `bun test` 运行。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { asRecord } from "@/lib/json";

/** 游标载荷（业务自行定义的排序键） */
export interface CursorPayload {
  /** 载荷格式版本（当前 1） */
  v: 1;
  /** 排序键字段（字符串或整数） */
  [key: string]: string | number | boolean | null;
}

/** 游标编解码器（DI seam：测试注入固定密钥） */
export interface CursorCodec {
  /** 编码为不透明字符串 */
  encode(payload: CursorPayload): string;
  /** 解码；非法/被篡改/密钥轮换后抛 {@link CursorError} */
  decode(token: string): CursorPayload;
}

/** 游标错误（路由层映射为 `422 EC-55 data.field=cursor`） */
export class CursorError extends Error {
  /** 稳定原因码，便于日志检索 */
  public readonly reason: "malformed" | "decrypt_failed" | "bad_payload";

  constructor(reason: "malformed" | "decrypt_failed" | "bad_payload") {
    super(`游标不可用：${reason}`);
    this.name = "CursorError";
    this.reason = reason;
  }
}

/** 附加认证数据：绑定版本，避免跨版本重放 */
const AAD = Buffer.from("moatbit-cursor-v1", "utf8");
/** IV 长度（GCM 推荐 12 字节） */
const IV_LENGTH = 12;
/** 认证标签长度（GCM 128-bit） */
const TAG_LENGTH = 16;

/**
 * 由口令派生 32 字节密钥（sha256 足够：密钥本身是高熵随机串，不是用户口令）。
 *
 * @param secret - `CURSOR_SECRET`
 * @returns 32 字节密钥
 */
function deriveKey(secret: string): Buffer {
  if (secret.length < 32) {
    throw new Error("CURSOR_SECRET 至少 32 字符（高熵随机串，不是用户口令）");
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

/**
 * 构造游标编解码器。
 *
 * @param secret - `CURSOR_SECRET`（≥32 字符）
 * @returns 编解码器
 */
export function createCursorCodec(secret: string): CursorCodec {
  const key = deriveKey(secret);
  return {
    encode(payload: CursorPayload): string {
      const iv = randomBytes(IV_LENGTH);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(AAD);
      const body = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, body]).toString("base64url");
    },
    decode(token: string): CursorPayload {
      const raw = decodeBase64Url(token);
      if (raw.length <= IV_LENGTH + TAG_LENGTH) throw new CursorError("malformed");
      const iv = raw.subarray(0, IV_LENGTH);
      const tag = raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
      const body = raw.subarray(IV_LENGTH + TAG_LENGTH);
      let plaintext: string;
      try {
        const decipher = createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAAD(AAD);
        decipher.setAuthTag(tag);
        plaintext = Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
      } catch {
        // 篡改与密钥轮换在密码学上不可区分，统一按 decrypt_failed 处理
        throw new CursorError("decrypt_failed");
      }
      const parsed = parsePayload(plaintext);
      if (!parsed) throw new CursorError("bad_payload");
      return parsed;
    },
  };
}

/**
 * 宽容的 base64url 解码（非法字符/长度 → malformed）。
 *
 * @param token - 游标串
 * @returns 原始字节
 */
function decodeBase64Url(token: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(token)) throw new CursorError("malformed");
  const buffer = Buffer.from(token, "base64url");
  // Node 的 base64 解码对非法尾巴容错，长度回验可挡住截断
  if (buffer.toString("base64url") !== token) throw new CursorError("malformed");
  return buffer;
}

/**
 * 解析并校验载荷形状。
 *
 * @param text - 解密后的 JSON 文本
 * @returns 合法载荷或 null
 */
function parsePayload(text: string): CursorPayload | null {
  const value = tryParseJson(text);
  if (typeof value !== "object" || value === null) return null;
  const record = asRecord(value);
  if (record.v !== 1) return null;
  const payload: CursorPayload = { v: 1 };
  for (const [key, item] of Object.entries(record)) {
    if (key === "v") continue;
    if (item !== null && !isPrimitive(item)) return null;
    payload[key] = item;
  }
  return payload;
}

/**
 * 解析 JSON，失败返回 null（不外抛）。
 *
 * @param text - JSON 文本
 * @returns 解析结果
 */
function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * 是否为可安全放进游标的原始值（字符串/数字/布尔）。
 *
 * @param value - 待判定值
 * @returns 是否原始值
 */
function isPrimitive(value: unknown): value is string | number | boolean {
  const type = typeof value;
  return type === "string" || type === "number" || type === "boolean";
}
