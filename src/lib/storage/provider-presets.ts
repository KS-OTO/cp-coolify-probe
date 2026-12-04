/**
 * 对象存储平台预设（issue #179）：endpoint / publicBase 推导与规范化。
 *
 * 预设平台按官方 virtual-hosted 形态生成 endpoint：
 * - 腾讯云 COS：`https://{bucket}.cos.{region}.myqcloud.com`
 * - 阿里云 OSS（S3 兼容）：`https://{bucket}.s3.oss-{region}.aliyuncs.com`
 * - 标准 S3 兼容：使用管理员提供的 endpoint（MinIO / 七牛 / 自建网关等）
 *
 * 纯函数、零网络、零 DB；DB 与驱动层共用同一套校验口径。
 */

/** 支持的平台标识（与 `src/db/schema/storage-backends.ts` 同源，测试校验奇偶） */
export const STORAGE_PROVIDER_VALUES = ["tencent-cos", "aliyun-oss", "s3-compatible"] as const;
export type StorageProvider = (typeof STORAGE_PROVIDER_VALUES)[number];

/** 桶寻址方式（auto 按 endpoint 主机名推断） */
export const STORAGE_ADDRESSING_VALUES = ["auto", "virtual-hosted", "path"] as const;
export type StorageAddressing = (typeof STORAGE_ADDRESSING_VALUES)[number];

/** endpoint 配置目标 */
export interface StorageEndpointTarget {
  provider: StorageProvider;
  bucket: string;
  region: string;
  /** 标准 S3 兼容平台必填；预设平台忽略（按 bucket+region 推导） */
  endpoint?: string | null;
}

/** 公开基址配置目标 */
export interface StoragePublicBaseTarget extends StorageEndpointTarget {
  publicBaseUrl?: string | null;
  addressing?: StorageAddressing;
}

/** 平台/寻址白名单判定 */
export function isStorageProvider(value: string): value is StorageProvider {
  return (STORAGE_PROVIDER_VALUES as readonly string[]).includes(value);
}

/** 寻址方式白名单判定 */
export function isStorageAddressing(value: string): value is StorageAddressing {
  return (STORAGE_ADDRESSING_VALUES as readonly string[]).includes(value);
}

/**
 * 按平台生成公开访问基址。
 *
 * 与客户端 endpoint 不同：阿里云 OSS 的 S3 兼容 Endpoint
 * （`{bucket}.s3.oss-{region}.aliyuncs.com`）只服务 S3 API，不能作为公开直链
 * 域名；公开读取必须使用 OSS 原生域名
 * （`{bucket}.oss-{region}.aliyuncs.com`）或 CDN/自定义域名。
 *
 * @param provider - 平台标识
 * @param bucket - 桶名
 * @param region - 区域
 * @returns 公开访问基址（无尾斜杠）
 * @throws Error 未知平台 / 非法桶名或区域
 */
export function buildProviderPublicBase(
  provider: StorageProvider,
  bucket: string,
  region: string,
): string {
  return buildProviderHost(
    provider,
    normalizeStorageBucket(bucket),
    normalizeStorageRegion(region),
    "public",
  );
}

/**
 * 规范化 endpoint：仅接受 http(s)、去除尾斜杠、拒绝凭据/查询/片段。
 *
 * @param raw - 管理员输入或环境值
 * @returns 规范化后的 endpoint
 * @throws Error `STORAGE_CONFIG_INVALID`（空值/非 http(s)/含凭据/畸形）
 */
export function normalizeStorageEndpoint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("STORAGE_CONFIG_INVALID：endpoint 不能为空");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("STORAGE_CONFIG_INVALID：endpoint 必须为合法 URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("STORAGE_CONFIG_INVALID：endpoint 仅支持 http(s)");
  }
  if (url.username || url.password) {
    throw new Error("STORAGE_CONFIG_INVALID：endpoint 不得包含凭据");
  }
  if (url.search || url.hash) {
    throw new Error("STORAGE_CONFIG_INVALID：endpoint 不得包含查询串或片段");
  }
  assertAllowedEndpointHost(url.hostname);
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/** 云元数据/链路本地地址永远不可能是对象存储；显式拒绝，收敛 SSRF 面 */
function assertAllowedEndpointHost(hostname: string): void {
  // WHATWG URL 会保留尾点，IPv6 带方括号；先规范化再判定，避免绕过
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  const bare = host.replace(/^\[|\]$/g, "");
  if (isMetadataHost(host, bare)) {
    throw new Error("STORAGE_CONFIG_INVALID：endpoint 不得指向链路本地/元数据地址");
  }
}

/** IPv4/链路本地/云元数据主机名判定 */
function isIpv4MetadataHost(host: string): boolean {
  return host.startsWith("169.254.") || host === "metadata.google.internal";
}

/** IPv6 链路本地/ULA/AWS 元数据判定 */
function isIpv6MetadataHost(bare: string): boolean {
  if (bare === "fd00:ec2::254") return true;
  if (/^::ffff:a9fe:[0-9a-f]{1,4}$/.test(bare)) return true;
  return /^fe[89ab][0-9a-f]:/.test(bare) || /^f[cd][0-9a-f]{2}:/.test(bare);
}

/**
 * 汇总主机名/裸 IPv6 的元数据判定。
 *
 * @param host - 去尾点小写主机名
 * @param bare - 去方括号 IPv6
 * @returns 是否应拒绝
 */
function isMetadataHost(host: string, bare: string): boolean {
  return isIpv4MetadataHost(host) || isIpv6MetadataHost(bare);
}

/**
 * 校验 bucket：非空、无协议/斜杠/空白，仅允许字母数字与 `._-`。
 *
 * @param bucket - 桶名
 * @returns 去空白后的桶名
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
export function normalizeStorageBucket(bucket: string): string {
  const trimmed = bucket.trim();
  if (!trimmed) throw new Error("STORAGE_CONFIG_INVALID：bucket 不能为空");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(trimmed)) {
    throw new Error("STORAGE_CONFIG_INVALID：bucket 仅允许字母数字与 . _ -");
  }
  return trimmed;
}

/**
 * 校验 region：非空、仅允许小写字母数字与连字符。
 *
 * @param region - 区域标识（如 ap-chengdu / cn-hangzhou / us-east-1）
 * @returns 去空白后的 region
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
export function normalizeStorageRegion(region: string): string {
  const trimmed = region.trim();
  if (!trimmed) throw new Error("STORAGE_CONFIG_INVALID：region 不能为空");
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(trimmed)) {
    throw new Error("STORAGE_CONFIG_INVALID：region 仅允许小写字母数字与连字符");
  }
  return trimmed;
}

/**
 * 按平台生成官方 virtual-hosted endpoint。
 *
 * @param provider - 平台标识
 * @param bucket - 桶名
 * @param region - 区域
 * @returns 含协议的 endpoint
 * @throws Error 未知平台
 */
export function buildProviderEndpoint(
  provider: StorageProvider,
  bucket: string,
  region: string,
): string {
  return buildProviderHost(
    provider,
    normalizeStorageBucket(bucket),
    normalizeStorageRegion(region),
    "endpoint",
  );
}

/** 平台 host 模板（endpoint 与公开基址仅阿里云 OSS 不同）。 */
function buildProviderHost(
  provider: StorageProvider,
  bucket: string,
  region: string,
  kind: "endpoint" | "public",
): string {
  switch (provider) {
    case "tencent-cos":
      return `https://${bucket}.cos.${region}.myqcloud.com`;
    case "aliyun-oss":
      return kind === "endpoint"
        ? `https://${bucket}.s3.oss-${region}.aliyuncs.com`
        : `https://${bucket}.oss-${region}.aliyuncs.com`;
    case "s3-compatible":
      throw new Error(
        kind === "endpoint"
          ? "STORAGE_CONFIG_INVALID：s3-compatible 必须提供 endpoint"
          : "STORAGE_CONFIG_INVALID：s3-compatible 公开基址需显式配置",
      );
    default:
      throw new Error("STORAGE_CONFIG_INVALID：未知 provider");
  }
}

/**
 * 解析后端实际 endpoint：预设平台按 bucket+region 推导，标准 S3 使用配置值。
 *
 * @param target - 平台/桶/区域/endpoint
 * @returns 规范化 endpoint
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
export function resolveBackendEndpoint(target: StorageEndpointTarget): string {
  if (!isStorageProvider(target.provider)) {
    throw new Error("STORAGE_CONFIG_INVALID：未知 provider");
  }
  normalizeStorageBucket(target.bucket);
  normalizeStorageRegion(target.region);
  if (target.provider === "s3-compatible") {
    if (!target.endpoint?.trim()) {
      throw new Error("STORAGE_CONFIG_INVALID：s3-compatible 必须提供 endpoint");
    }
    return normalizeStorageEndpoint(target.endpoint);
  }
  return buildProviderEndpoint(target.provider, target.bucket, target.region);
}

/**
 * 解析驱动客户端使用的 endpoint（virtual-hosted 时确保主机名含 bucket）。
 *
 * @param target - 平台/桶/区域/endpoint/寻址方式
 * @returns 驱动客户端 endpoint
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
export function resolveBackendClientEndpoint(target: StoragePublicBaseTarget): string {
  const endpoint = resolveBackendEndpoint(target);
  if ((target.addressing ?? "auto") !== "virtual-hosted") return endpoint;
  const bucket = normalizeStorageBucket(target.bucket);
  return new URL(endpoint).hostname.startsWith(`${bucket}.`)
    ? endpoint
    : prefixBucketHost(endpoint, bucket);
}

/**
 * 解析对象公开访问基址（旧头像/logo 归属清理与 `publicUrl` 共用）。
 *
 * 优先级：显式 `publicBaseUrl` > 平台原生公开域名（COS/OSS）> 按 endpoint
 * 形态推导（标准 S3 兼容：virtual-hosted 用 endpoint，path-style 追加 bucket）。
 *
 * 预设平台的公开域名与客户端 endpoint 不同：OSS 客户端走
 * `{bucket}.s3.oss-{region}.aliyuncs.com`，公开直链必须是
 * `{bucket}.oss-{region}.aliyuncs.com`。
 *
 * @param target - 平台/桶/区域/endpoint/公开基址/寻址方式
 * @returns 去尾斜杠的公开基址
 * @throws Error `STORAGE_CONFIG_INVALID`
 */
export function resolveBackendPublicBase(target: StoragePublicBaseTarget): string {
  if (target.publicBaseUrl?.trim()) {
    return normalizeStorageEndpoint(target.publicBaseUrl);
  }
  if (target.provider !== "s3-compatible") {
    return buildProviderPublicBase(target.provider, target.bucket, target.region);
  }
  const endpoint = resolveBackendEndpoint(target);
  const bucket = normalizeStorageBucket(target.bucket);
  const addressing = target.addressing ?? "auto";
  if (addressing === "path") return `${endpoint}/${bucket}`;
  if (addressing === "virtual-hosted") return resolveBackendClientEndpoint(target);
  const host = new URL(endpoint).hostname;
  return host.startsWith(`${bucket}.`) ? endpoint : `${endpoint}/${bucket}`;
}

/**
 * 拒绝把 S3 兼容 Endpoint 当作阿里云 OSS 的公开访问域名。
 *
 * OSS 的 S3 Endpoint 只服务签名 API，匿名直链不会命中；公开基址必须是原生
 * 域名（`{bucket}.oss-{region}.aliyuncs.com`）或 CDN/自定义域名。线上曾因
 * 该字段误填 S3 Endpoint 导致连接测试 `public read failed: HTTP 403`。
 *
 * @param target - 平台/桶/地域/endpoint/公开基址/寻址方式
 * @throws Error `STORAGE_CONFIG_INVALID`（公开基址误用 S3 Endpoint）
 */
export function assertPublicBaseNotClientEndpoint(target: StoragePublicBaseTarget): void {
  const publicBaseUrl = target.publicBaseUrl;
  if (target.provider !== "aliyun-oss" || !publicBaseUrl) return;
  const clientEndpoint = resolveBackendClientEndpoint(target);
  if (normalizeStorageEndpoint(publicBaseUrl) !== normalizeStorageEndpoint(clientEndpoint)) return;
  const bucket = normalizeStorageBucket(target.bucket);
  const region = normalizeStorageRegion(target.region);
  throw new Error(
    "STORAGE_CONFIG_INVALID：阿里云 OSS 公开访问域名不能使用 S3 Endpoint，" +
      `请填原生域名 https://${bucket}.oss-${region}.aliyuncs.com 或 CDN 域名`,
  );
}

/**
 * 将 endpoint 主机名改写为 `<bucket>.<host>`（virtual-hosted 寻址）。
 *
 * @param endpoint - 已规范化 endpoint
 * @param bucket - 桶名
 * @returns virtual-hosted endpoint
 */
function prefixBucketHost(endpoint: string, bucket: string): string {
  const url = new URL(endpoint);
  url.hostname = `${bucket}.${url.hostname}`;
  return normalizeStorageEndpoint(url.toString());
}
