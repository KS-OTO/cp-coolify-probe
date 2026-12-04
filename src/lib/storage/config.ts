/**
 * 存储路由配置加载与短 TTL 缓存（issue #179）。
 *
 * 配置来源为 `storage_backends` + `storage_scope_routes` + `system_settings`；
 * 本模块只负责「取快照 + 缓存」，不构造驱动（避免与 registry/驱动层循环依赖）。
 *
 * - TTL 5s：admin 保存后由 DAL / Server Action 调用 `invalidateStorageConfigCache`
 *   显式失效；TTL 只是兜底，避免多实例/漏调用时永久陈旧
 * - DB 不可用不在此吞错：registry 捕获后回落 local（见 registry 注释）
 * - 测试注入：`loadStorageConfig(loader)` 传自定义 loader；同一 loader 引用共享缓存
 */
import type { StorageAddressing, StorageProvider } from "./provider-presets";
import type { StorageScopeId } from "./types";

/** 配置缓存 TTL（毫秒） */
export const STORAGE_CONFIG_TTL_MS = 5_000;

/** 路由快照中的后端配置（不含密钥） */
export interface StorageBackendConfig {
  id: string;
  name: string;
  provider: StorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  publicBaseUrl: string | null;
  addressing: StorageAddressing;
  enabled: boolean;
  /** 是否允许对象级公开读（public scope 依赖；连接测试据此验证直链） */
  publicRead: boolean;
  /** 配置版本标记（DAL 每次写入推进；驱动缓存据此失效） */
  updatedAt: string;
}

/** 存储路由快照 */
export interface StorageRoutingConfig {
  /** `storage.enabled` 总开关；关闭时全部 scope 回落 local */
  masterEnabled: boolean;
  /** scope → backendId（未绑定 = 缺键） */
  routes: Partial<Record<StorageScopeId, string>>;
  /** 全部后端（含停用；解析时对停用后端 fail-closed） */
  backends: StorageBackendConfig[];
}

/** 后端运行时配置（含解密后的密钥；仅驱动构造使用，绝不回传管理端） */
export interface StorageBackendRuntimeConfig {
  id: string;
  provider: StorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBaseUrl: string | null;
  addressing: StorageAddressing;
  /** 是否允许对象级公开读（探针据此走 public ACL 并验证匿名直链） */
  publicRead: boolean;
}

/** 配置加载器（测试可注入） */
export type StorageConfigLoader = () => Promise<StorageRoutingConfig>;

interface CacheEntry {
  generation: number;
  value: StorageRoutingConfig;
  expiresAt: number;
}

/** 显式 loader 的缓存（同一函数引用视为同一来源） */
const loaderCaches = new WeakMap<StorageConfigLoader, CacheEntry>();
/** 默认 loader（DB）缓存 */
let defaultCache: CacheEntry | null = null;
/** 显式 loader 的并发去重 */
const loaderInFlight = new WeakMap<StorageConfigLoader, Promise<StorageRoutingConfig>>();
/** 默认 loader 的并发去重 */
let defaultInFlight: Promise<StorageRoutingConfig> | null = null;
/** 失效代际：invalidate 后旧 WeakMap 条目自动作废 */
let generation = 0;

/**
 * 读取 DB 路由快照（默认 loader）。
 *
 * @returns 路由快照
 * @throws Error DB 不可用 / 查询失败（由 registry 决定回落或 fail-closed）
 */
async function defaultLoader(): Promise<StorageRoutingConfig> {
  // 动态 import 是刻意的：DAL 静态引用本模块的 invalidateStorageConfigCache，
  // 若此处静态引用 DAL 会形成循环；且 storage lib 的纯函数测试不应加载 DB/server-only。
  const { loadStorageRoutingConfig } = await import("@/data/storage-routing");
  return loadStorageRoutingConfig();
}

/**
 * 失效配置缓存（admin 保存 / DAL 写入后调用）。
 *
 * 纯同步、不触 DB、不抛错；默认缓存直接清空，显式 loader 缓存靠代际递增作废。
 */
export function invalidateStorageConfigCache(): void {
  generation += 1;
  defaultCache = null;
  defaultInFlight = null;
}

/**
 * 读取存储路由快照（带 TTL 缓存与并发去重）。
 *
 * @param loader - 可选自定义 loader（测试注入；同一引用共享缓存）
 * @returns 路由快照
 */
export async function loadStorageConfig(
  loader?: StorageConfigLoader,
): Promise<StorageRoutingConfig> {
  const cached = readCache(loader);
  if (cached) return cached;

  const inFlight = loader ? loaderInFlight.get(loader) : defaultInFlight;
  if (inFlight) return inFlight;

  const pending = (async () => {
    const value = await (loader ?? defaultLoader)();
    writeCache(loader, value);
    return value;
  })();
  if (loader) loaderInFlight.set(loader, pending);
  else defaultInFlight = pending;

  try {
    return await pending;
  } finally {
    if (loader) loaderInFlight.delete(loader);
    else defaultInFlight = null;
  }
}

/**
 * 读取未过期的缓存条目。
 *
 * @param loader - 显式 loader；省略读默认缓存
 * @returns 命中且代际有效的快照；否则 null
 */
function readCache(loader?: StorageConfigLoader): StorageRoutingConfig | null {
  const entry = loader ? loaderCaches.get(loader) : defaultCache;
  if (!entry || entry.generation !== generation || entry.expiresAt <= Date.now()) return null;
  return entry.value;
}

/**
 * 写入缓存条目（携带当前代际）。
 *
 * @param loader - 显式 loader；省略写默认缓存
 * @param value - 路由快照
 */
function writeCache(loader: StorageConfigLoader | undefined, value: StorageRoutingConfig): void {
  const entry: CacheEntry = {
    generation,
    value,
    expiresAt: Date.now() + STORAGE_CONFIG_TTL_MS,
  };
  if (loader) loaderCaches.set(loader, entry);
  else defaultCache = entry;
}
