/**
 * 存储驱动工厂（issue #179）：后端运行时配置 → `StorageDriver`。
 *
 * 仅服务端使用；密钥只存在于调用栈内存，不写日志、不进入 DTO。
 */
import type { StorageBackendRuntimeConfig } from "./config";
import { createS3Driver } from "./drivers/s3";
import { resolveBackendClientEndpoint, resolveBackendPublicBase } from "./provider-presets";
import type { StorageDriver } from "./types";

/**
 * 按后端配置构造 S3 兼容驱动。
 *
 * 预设平台（COS/OSS）固定 virtual-hosted；标准 S3 兼容平台遵循配置的
 * `addressing`（auto/path/virtual-hosted）。公开基址缺省时按 endpoint 推导。
 *
 * @param config - 含解密密钥的后端配置
 * @returns 存储驱动
 * @throws Error `STORAGE_CONFIG_INVALID`（endpoint/bucket/region 非法）
 */
export function createStorageDriverFromBackend(config: StorageBackendRuntimeConfig): StorageDriver {
  const addressing = config.provider === "s3-compatible" ? config.addressing : "virtual-hosted";
  const target = {
    provider: config.provider,
    endpoint: config.endpoint,
    bucket: config.bucket,
    region: config.region,
    addressing,
  };
  return createS3Driver({
    name: config.id,
    endpoint: resolveBackendClientEndpoint(target),
    region: config.region,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    publicBaseUrl: resolveBackendPublicBase({ ...target, publicBaseUrl: config.publicBaseUrl }),
    addressing,
  });
}
