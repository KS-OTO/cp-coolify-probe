/**
 * 对象读取（服务端核验用）。
 *
 * 用途：诊断包上传后核验「对象存在 + 字节数 + sha256」是否与声明一致。
 * 优先用驱动自带的 `readObject`（local），否则用短期预签名 GET 回源（s3）。
 */
import type { StorageDriver } from "./types";

/**
 * 读取对象字节；对象不存在返回 null。
 *
 * @param driver - 存储驱动
 * @param key - 已校验的对象键
 * @returns 字节；不存在 → null
 * @throws Error 回源失败（网络/5xx/签名错误）
 */
export async function readStoredObject(
  driver: StorageDriver,
  key: string,
): Promise<Uint8Array | null> {
  if (driver.readObject !== undefined) return driver.readObject(key);

  const response = await fetch(driver.presignGet(key, 60));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`对象读取失败：HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
