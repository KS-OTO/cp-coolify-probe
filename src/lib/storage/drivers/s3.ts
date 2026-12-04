import { assertSafeObjectKey } from "../keys";
import { buildPresignedPost } from "../presign-post";
import type { StorageAddressing } from "../provider-presets";
import type { StorageEnv } from "../registry";
/**
 * S3 兼容对象存储驱动：经 `Bun.S3Client` 连接任意 S3 兼容平台。
 *
 * 兼容性（endpoint 模式）：腾讯云 COS（项目基线）/ MinIO / 七牛 Kodo / 阿里 OSS 等；
 * 新平台启用前必须完成连通性 POC（issue #90 验收项）。
 * 配置来源二选一：
 * - DB 后端配置对象（issue #179，`createS3Driver(config)`）
 * - 环境变量配置块 `STORAGE_<NAME>_*`（`createS3Driver(name, env)`，兼容旧测试）
 */
import type { StorageDriver } from "../types";

/** 驱动构造配置（DB 后端解析后的形态；密钥仅在服务端内存） */
export interface S3DriverConfig {
  /** 驱动注册名（DB 后端 ID） */
  name: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** 公开基址（已去尾斜杠） */
  publicBaseUrl: string;
  /** 桶寻址方式（默认 auto） */
  addressing?: StorageAddressing;
}

/**
 * 读取驱动配置项（缺失时 fail-fast，错误信息只含配置键名，不含值）。
 *
 * @param env - 环境变量视图
 * @param prefix - 配置键前缀（如 `STORAGE_COSIMG_`）
 * @param suffix - 配置键后缀（如 `ENDPOINT`）
 * @param driverName - 驱动注册名（错误提示用）
 * @returns 配置值
 * @throws Error 配置缺失
 */
function requireConfig(
  env: StorageEnv,
  prefix: string,
  suffix: string,
  driverName: string,
): string {
  const value = env[`${prefix}${suffix}`];
  if (!value) {
    throw new Error(`STORAGE_MISCONFIGURED：驱动 ${driverName} 缺少配置 ${prefix}${suffix}`);
  }
  return value;
}

/**
 * S3Client 配置解析入参（兼容 path-style 与 virtual-hosted）。
 *
 * 腾讯云 COS 等平台强制 virtual-hosted；主机名已以 `<bucket>.` 开头时省略
 * S3Client 的 bucket，避免重复拼接。
 */
export interface ResolveS3ClientConfigInput {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  addressing?: StorageAddressing | undefined;
}

/**
 * 解析 S3Client 构造配置（对象入参，避免超过结构度量参数上限）。
 *
 * @param input - endpoint/bucket/region/凭据/寻址
 * @returns Bun.S3Client 配置
 */
export function resolveS3ClientConfig(input: ResolveS3ClientConfigInput): {
  accessKeyId: string;
  secretAccessKey: string;
  bucket?: string;
  endpoint: string;
  region: string;
} {
  const { endpoint, bucket, region, accessKeyId, secretAccessKey, addressing = "auto" } = input;
  let virtualHosted: boolean;
  if (addressing === "virtual-hosted") {
    virtualHosted = true;
  } else if (addressing === "path") {
    virtualHosted = false;
  } else {
    virtualHosted = false;
    try {
      virtualHosted = new URL(endpoint).hostname.startsWith(`${bucket}.`);
    } catch {
      // 畸形 endpoint 交由 S3Client 构造时抛错，此处不吞异常语义
    }
  }
  return {
    accessKeyId,
    secretAccessKey,
    ...(virtualHosted ? {} : { bucket }),
    endpoint,
    region,
  };
}

/**
 * 读取环境变量配置块并归一为驱动配置。
 *
 * @param name - 驱动注册名
 * @param env - 环境变量视图
 * @returns 驱动配置
 * @throws Error 配置缺失（错误只含键名）
 */
function configFromEnv(name: string, env: StorageEnv): S3DriverConfig {
  const prefix = `STORAGE_${name.toUpperCase()}_`;
  return {
    name,
    endpoint: requireConfig(env, prefix, "ENDPOINT", name),
    region: requireConfig(env, prefix, "REGION", name),
    bucket: requireConfig(env, prefix, "BUCKET", name),
    accessKeyId: requireConfig(env, prefix, "ACCESS_KEY", name),
    secretAccessKey: requireConfig(env, prefix, "SECRET_KEY", name),
    publicBaseUrl: requireConfig(env, prefix, "PUBLIC_BASE_URL", name),
  };
}

/**
 * 校验配置对象必填项（错误只含字段名，不含值）。
 *
 * @param value - 配置值
 * @param field - 字段名（错误提示用）
 * @param name - 驱动注册名
 * @returns 非空配置值
 * @throws Error 配置缺失
 */
function requireConfigField(value: string | undefined, field: string, name: string): string {
  if (!value) {
    throw new Error(`STORAGE_MISCONFIGURED：驱动 ${name} 缺少配置 ${field}`);
  }
  return value;
}

/**
 * 创建 S3 兼容存储驱动。
 *
 * 每次调用返回独立实例（S3Client 构造廉价；避免引入按名缓存导致的
 * 跨请求/测试顺序耦合）。配置缺失 fail-fast，错误信息只含键名不含值。
 *
 * @param name - 驱动注册名（如 `cosimg`）
 * @param env - 环境变量视图
 * @returns s3 存储驱动实例
 * @throws Error 配置缺失（ENDPOINT/REGION/BUCKET/ACCESS_KEY/SECRET_KEY/PUBLIC_BASE_URL）
 */
export function createS3Driver(name: string, env?: StorageEnv): StorageDriver;
/**
 * 以 DB 后端配置创建 S3 兼容驱动（issue #179）。
 *
 * @param config - 驱动配置（含解密后的密钥）
 * @returns s3 存储驱动实例
 * @throws Error 必填配置缺失
 */
export function createS3Driver(config: S3DriverConfig): StorageDriver;
export function createS3Driver(
  nameOrConfig: string | S3DriverConfig,
  env: StorageEnv = process.env,
): StorageDriver {
  const config = typeof nameOrConfig === "string" ? configFromEnv(nameOrConfig, env) : nameOrConfig;
  const { name } = config;
  const endpoint = requireConfigField(config.endpoint, "ENDPOINT", name);
  const region = requireConfigField(config.region, "REGION", name);
  const bucket = requireConfigField(config.bucket, "BUCKET", name);
  const accessKeyId = requireConfigField(config.accessKeyId, "ACCESS_KEY", name);
  const secretAccessKey = requireConfigField(config.secretAccessKey, "SECRET_KEY", name);
  const publicBase = requireConfigField(config.publicBaseUrl, "PUBLIC_BASE_URL", name).replace(
    /\/+$/,
    "",
  );

  const client = new Bun.S3Client(
    resolveS3ClientConfig({
      endpoint,
      bucket,
      region,
      accessKeyId,
      secretAccessKey,
      addressing: config.addressing ?? "auto",
    }),
  );

  const driver: StorageDriver = {
    name,

    async putObject(key, data, contentType, access) {
      assertSafeObjectKey(key);
      // public scope（头像/组织 Logo 等）需对象级 public-read：COS 桶默认私有，
      // 不设 ACL 时 PUBLIC_BASE_URL 直链返回 403（#90 线上实测）。
      await client.file(key).write(Buffer.from(data), {
        type: contentType,
        ...(access === "public" ? { acl: "public-read" as const } : {}),
      });
    },

    // S3 DeleteObject 天然幂等（对象不存在返回 204），无需存在性检查
    async deleteObject(key) {
      assertSafeObjectKey(key);
      await client.file(key).delete();
    },

    publicUrl(key) {
      return `${publicBase}/${key}`;
    },

    presignGet(key, expiresInSeconds) {
      assertSafeObjectKey(key);
      return client.presign(key, { expiresIn: expiresInSeconds, method: "GET" });
    },

    // POST 直传需自带表单策略（`content-length-range`），Bun 的 URL 签名不覆盖
    presignPost(options) {
      return buildPresignedPost({
        ...options,
        endpoint,
        bucket,
        region,
        accessKeyId,
        secretAccessKey,
      });
    },
  };

  return driver;
}
