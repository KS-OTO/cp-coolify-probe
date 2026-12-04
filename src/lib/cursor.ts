/**
 * 分页游标运行时（`CURSOR_SECRET` → 编解码器）。
 *
 * 契约 C-05：游标是**不透明串**，端侧不得解析。明文游标会泄漏内部排序键与写入节律，
 * 且可被改写为任意区间（越权取数的经典入口）；因此统一用 AES-256-GCM 加密，
 * 密钥由环境变量注入。轮换密钥后旧游标一律无法解密 → 上层映射 `422 EC-55`
 * （不是 500）。
 *
 * @remarks
 * - 密钥缺失即抛错：宁可启动失败，也不能悄悄退化成明文游标。
 * - 编解码器按密钥缓存，密钥变更时自动重建（测试与轮换都不必重启进程）。
 */
import "server-only";
import {
  createCursorCodec,
  CursorError,
  type CursorCodec,
  type CursorPayload,
} from "@/lib/contract/cursor";

/** 已构造的编解码器缓存（密钥变化时失效） */
let cached: { secret: string; codec: CursorCodec } | null = null;

/**
 * 读取 `CURSOR_SECRET` 并返回编解码器。
 *
 * @returns 当前密钥对应的编解码器
 * @throws 密钥未配置或短于 32 字符
 */
function resolveCodec(): CursorCodec {
  const secret = (process.env.CURSOR_SECRET ?? "").trim();
  if (secret === "") {
    throw new Error("CURSOR_SECRET 未配置（分页游标加密主密钥，≥32 字符高熵随机串）");
  }
  if (cached === null || cached.secret !== secret) {
    cached = { secret, codec: createCursorCodec(secret) };
  }
  return cached.codec;
}

/**
 * 编码游标（服务端专用）。
 *
 * @param payload - 业务排序键（`v` 固定为 1）
 * @returns base64url 不透明串
 */
export function encodeCursor(payload: CursorPayload): string {
  return resolveCodec().encode(payload);
}

/**
 * 解码游标（服务端专用）。
 *
 * @param token - 端侧回传的游标
 * @returns 解密后的载荷
 * @throws {CursorError} 篡改、截断或密钥轮换
 */
export function decodeCursor(token: string): CursorPayload {
  return resolveCodec().decode(token);
}

/**
 * 宽容解码：失败返回 `null`（用于「非法游标回退首屏」的端点）。
 *
 * @param token - 端侧回传的游标
 * @returns 载荷或 `null`
 */
export function tryDecodeCursor(token: string | null | undefined): CursorPayload | null {
  if (token === null || token === undefined || token === "") return null;
  try {
    return decodeCursor(token);
  } catch (error) {
    if (error instanceof CursorError) return null;
    throw error;
  }
}

/**
 * 清空编解码器缓存（仅测试与热轮换用）。
 */
export function resetCursorCodec(): void {
  cached = null;
}
