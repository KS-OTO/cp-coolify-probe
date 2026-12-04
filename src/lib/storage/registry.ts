import { nonEmpty } from "@/lib/text";

import {
  invalidateStorageConfigCache as invalidateConfigCache,
  loadStorageConfig,
  type StorageBackendConfig,
  type StorageBackendRuntimeConfig,
  type StorageConfigLoader,
  type StorageRoutingConfig,
} from "./config";
import { createStorageDriverFromBackend } from "./driver-factory";
import { createLocalDriver } from "./drivers/local";
import { resolveBackendPublicBase } from "./provider-presets";
/**
 * 存储注册表：scope 目录（上传点单一事实源）+ DB 驱动解析。
 *
 * 路由优先级（issue #179）：
 * 1. `storage.enabled` 总开关关闭 / scope 未绑定 / DB 不可用 → local 驱动
 * 2. scope 绑定后端 → 按 `storage_backends` 构造 S3 兼容驱动（fail-closed：
 *    后端缺失/停用/密钥不可解密时抛错，绝不静默回落 local）
 *
 * 配置快照由 `config.ts` 提供 5s TTL 缓存；admin 保存后调用
 * `invalidateStorageConfigCache` 立即失效（DAL 写入也会自动失效）。
 */
import type { StorageDriver, StorageScopeDef, StorageScopeId } from "./types";
import { ENABLED_SCOPES } from "./types";

/** 存储环境变量读取视图（测试可注入） */
export type StorageEnv = Readonly<Record<string, string | undefined>>;

/** 5MB 字节上限（单文件） */
const FIVE_MB = 5 * 1024 * 1024;

/** 站点 logo 上限（2MB；浏览器图标不需要更大） */
const TWO_MB = 2 * 1024 * 1024;

/**
 * 上传点目录（单一事实源）。
 *
 * P2 scope 仅声明、不接入 Action（`ENABLED_SCOPES` 控制）；接入新上传点 =
 * 目录加行 + ENABLED_SCOPES 启用 + Action 组合既有管道。
 */
export const SCOPE_CATALOG: Readonly<Record<StorageScopeId, StorageScopeDef>> = {
  avatar: {
    id: "avatar",
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: FIVE_MB,
    pathTemplate: "avatars/{ownerId}",
    access: "public",
  },
  "site-logo": {
    id: "site-logo",
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: TWO_MB,
    pathTemplate: "branding/site-logo",
    access: "public",
  },
  "org-logo": {
    id: "org-logo",
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: FIVE_MB,
    pathTemplate: "orgs/{ownerId}",
    access: "public",
  },
  "content-banner": {
    id: "content-banner",
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: FIVE_MB,
    pathTemplate: "content/banner",
    access: "public",
  },
  "content-rich-text": {
    id: "content-rich-text",
    mimeTypes: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: FIVE_MB,
    pathTemplate: "content/rich",
    access: "public",
  },
  document: {
    id: "document",
    mimeTypes: ["application/pdf"],
    maxBytes: 20 * 1024 * 1024,
    pathTemplate: "docs/{ownerId}",
    access: "presign",
    // 历史规则数据对象写 rule-data/...，读取与注销清理需兼容旧前缀
    objectKeyAliases: ["rule-data"],
    legacyPathTemplates: ["rule-data/{ownerId}"],
  },
  "rule-data": {
    id: "rule-data",
    mimeTypes: ["application/x-ndjson", "application/jsonl"],
    maxBytes: 5 * 1024 * 1024,
    pathTemplate: "rule-data/{ownerId}",
    access: "presign",
  },
  diagnostics: {
    id: "diagnostics",
    mimeTypes: ["application/zip", "application/octet-stream"],
    maxBytes: 20 * 1024 * 1024,
    pathTemplate: "diagnostics/{ownerId}",
    access: "presign",
  },
};

/**
 * 获取 scope 声明。
 *
 * @param scope - 存储范围标识
 * @returns 范围声明（目录内恒存在）
 */
export function getScopeDef(scope: StorageScopeId): StorageScopeDef {
  return SCOPE_CATALOG[scope];
}

/**
 * 由对象键反查 scope 声明；键不属于任何已登记 scope → null。
 *
 * `pathTemplate` 的 `{ownerId}` 视为单个路径段（不匹配空段），其余段按键
 * 前导段字面量比对（`content/banner` 命中 `content/banner/x.png`；
 * `avatars/{ownerId}` 命中 `avatars/u1/x.png`）。多个模板同时命中时最长
 * 模板胜出（确定性优先）。畸形键绝不抛错（返回 null 或命中应命中的模板），
 * 键安全性仍由 `assertSafeObjectKey` 把关——调用方须自行先校验。
 *
 * @param key - 对象键（`/` 分段；未经安全校验亦可调用）
 * @returns 命中的 scope 声明；无命中 → null
 */
// oxlint-disable-next-line complexity -- 主模板/最长匹配/历史别名三路判定
/** 模板是否匹配对象键段（`{ownerId}` 匹配任意非空段）。 */
function matchesTemplate(templatePath: string, segments: string[]): boolean {
  const template = templatePath.split("/");
  if (template.length > segments.length) return false;
  return template.every((segment, index) => {
    const actual = segments[index];
    if (segment === "{ownerId}") return actual !== undefined && actual !== "";
    return segment === actual;
  });
}

export function resolveScopeByObjectKey(key: string): StorageScopeDef | null {
  const segments = key.split("/");
  // 历史键前缀别名优先（rule-data/... 物理上属于 document scope）
  const aliased = Object.values(SCOPE_CATALOG).find((def) =>
    def.objectKeyAliases?.includes(segments[0] ?? ""),
  );
  if (aliased) return aliased;
  let best: StorageScopeDef | null = null;
  for (const def of Object.values(SCOPE_CATALOG)) {
    if (!matchesTemplate(def.pathTemplate, segments)) continue;
    if (best === null || def.pathTemplate.length > best.pathTemplate.length) best = def;
  }
  return best;
}

/**
 * 读端点是否允许匿名公开读。
 *
 * @param scope - scope 声明
 * @returns `access === "public"` → true（可 immutable 强缓存直出）；
 * `presign` → false（须授权读者且恒 no-store）
 */
export function isScopePubliclyReadable(scope: StorageScopeDef): boolean {
  return scope.access === "public";
}

/**
 * 断言 scope 已启用（P2 scope 接入前调用会抛错，防未声明先使用）。
 *
 * @param scope - 存储范围标识
 * @throws Error scope 未启用
 */
export function assertScopeEnabled(scope: StorageScopeId): void {
  if (!ENABLED_SCOPES.includes(scope)) {
    throw new Error(`存储范围未启用：${scope}`);
  }
}

/** 驱动缓存条目（按后端 ID；配置版本变化即重建） */
interface CachedDriver {
  fingerprint: string;
  driver: StorageDriver;
}

/** 驱动实例缓存（避免每次上传重建 S3Client；TTL 由配置快照控制） */
const driverCache = new Map<string, CachedDriver>();

/** 驱动缓存上限（后端数量有限；超限整体清空即可） */
const DRIVER_CACHE_MAX = 32;

/** DB 不可用告警去重（恢复后重置，便于下次故障再告警） */
let warnedConfigUnavailable = false;

/** 解析器可注入依赖（测试边界；生产全部使用默认实现） */
export interface StorageResolutionOptions {
  /** 本地驱动环境变量视图（STORAGE_LOCAL_ROOT / PUBLIC_BASE_URL） */
  env?: StorageEnv;
  /** 路由快照 loader（默认读 DB；测试注入） */
  configLoader?: StorageConfigLoader;
  /** 后端运行时配置 loader（默认读 DB 并解密；测试注入） */
  connectionLoader?: (backendId: string) => Promise<StorageBackendRuntimeConfig | null>;
}

/**
 * 读取后端运行时配置（含解密密钥）。
 *
 * @param backendId - 后端 ID
 * @param options - 解析选项（测试可注入 connectionLoader）
 * @returns 运行时配置；不存在返回 null
 */
async function loadConnection(
  backendId: string,
  options: StorageResolutionOptions,
): Promise<StorageBackendRuntimeConfig | null> {
  if (options.connectionLoader) return options.connectionLoader(backendId);
  // 动态 import 是刻意的：registry 的纯函数（scope 目录/键反查）被路由与
  // 单测复用，静态引用 DAL 会在模块加载时初始化 DB/server-only；DB 仅在真正
  // 需要构造驱动时加载（与 rule-data runtime 的惰性 DB 约定一致）。
  const { getStorageBackendConnection } = await import("@/data/storage-backends");
  return getStorageBackendConnection(backendId);
}

/**
 * 记录一次 DB 配置不可用告警（每个故障周期只告警一次）。
 *
 * @param error - 捕获的异常
 */
function warnConfigUnavailable(error: unknown): void {
  if (warnedConfigUnavailable) return;
  warnedConfigUnavailable = true;
  console.warn("[storage] 读取 DB 存储配置失败，回落 local 驱动", {
    message: error instanceof Error ? error.message : String(error),
  });
}

/** 后端配置版本指纹（含影响驱动构造的字段；不含密钥） */
function fingerprintOf(backend: StorageBackendConfig): string {
  return [
    backend.id,
    backend.updatedAt,
    backend.provider,
    backend.endpoint,
    backend.region,
    backend.bucket,
    backend.publicBaseUrl ?? "",
    backend.addressing,
    backend.enabled ? "1" : "0",
    backend.publicRead ? "1" : "0",
  ].join("|");
}

/**
 * 写入驱动缓存（超限时整体清空，避免无界增长）。
 *
 * @param backendId - 后端 ID
 * @param fingerprint - 配置版本指纹
 * @param driver - 驱动实例
 */
function rememberDriver(backendId: string, fingerprint: string, driver: StorageDriver): void {
  if (driverCache.size >= DRIVER_CACHE_MAX) driverCache.clear();
  driverCache.set(backendId, { fingerprint, driver });
}

/**
 * 失效存储配置与驱动缓存（admin 保存后调用）。
 *
 * 纯同步、不触 DB、不抛错；多实例部署下其他实例最多滞后一个 TTL。
 */
export function invalidateStorageConfigCache(): void {
  invalidateConfigCache();
  driverCache.clear();
  warnedConfigUnavailable = false;
}

/**
 * 校验 scope 绑定的后端可用（存在且启用），否则 fail-closed。
 *
 * @param config - 路由快照
 * @param scope - 存储范围
 * @param backendId - 绑定的后端 ID
 * @returns 可用的后端配置
 * @throws Error `STORAGE_MISCONFIGURED`
 */
function assertRoutableBackend(
  config: StorageRoutingConfig,
  scope: StorageScopeId,
  backendId: string,
): StorageBackendConfig {
  const backend = config.backends.find((candidate) => candidate.id === backendId);
  if (!backend) {
    throw new Error(`STORAGE_MISCONFIGURED：scope ${scope} 绑定的后端 ${backendId} 不存在`);
  }
  if (!backend.enabled) {
    throw new Error(`STORAGE_MISCONFIGURED：scope ${scope} 绑定的后端 ${backendId} 已停用`);
  }
  return backend;
}

/**
 * 解析可用后端对应的驱动（按配置版本缓存实例）。
 *
 * @param backend - 已校验可用的后端配置
 * @param scope - 存储范围（错误提示用）
 * @param options - 解析选项
 * @returns 存储驱动
 * @throws Error 运行时配置缺失 / 密钥解密失败
 */
async function resolveBackendDriver(
  backend: StorageBackendConfig,
  scope: StorageScopeId,
  options: StorageResolutionOptions,
): Promise<StorageDriver> {
  const fingerprint = fingerprintOf(backend);
  const cached = driverCache.get(backend.id);
  if (cached?.fingerprint === fingerprint) return cached.driver;

  const connection = await loadConnection(backend.id, options);
  if (!connection) {
    throw new Error(`STORAGE_MISCONFIGURED：scope ${scope} 绑定的后端 ${backend.id} 配置缺失`);
  }
  const driver = createStorageDriverFromBackend(connection);
  rememberDriver(backend.id, fingerprint, driver);
  return driver;
}

/**
 * 解析 scope 绑定的存储驱动。
 *
 * 路由优先级：总开关关闭 / scope 未绑定 / DB 不可用 → local；scope 绑定后端
 * → 构造 S3 兼容驱动。后端缺失、停用、密钥不可解密一律 fail-closed
 * （`STORAGE_MISCONFIGURED`），不静默回落 local。
 *
 * @param scope - 存储范围标识
 * @param options - 解析选项（本地 env / 测试 loader）
 * @returns 绑定的存储驱动
 * @throws Error `STORAGE_MISCONFIGURED`（绑定后端不可用）
 */
export async function resolveScopeDriver(
  scope: StorageScopeId,
  options: StorageResolutionOptions = {},
): Promise<StorageDriver> {
  const env = options.env ?? process.env;
  let config: StorageRoutingConfig;
  try {
    config = await loadStorageConfig(options.configLoader);
    warnedConfigUnavailable = false;
  } catch (error) {
    warnConfigUnavailable(error);
    return createLocalDriver(env);
  }
  if (!config.masterEnabled) return createLocalDriver(env);

  const backendId = config.routes[scope];
  if (!backendId) return createLocalDriver(env);

  const backend = assertRoutableBackend(config, scope, backendId);
  return resolveBackendDriver(backend, scope, options);
}

/**
 * 收集全部已配置后端的 publicBase（旧头像/logo 归属解析用）。
 *
 * local 基址恒在首位；DB 不可用时仅返回 local（不阻断清理流程）。包含停用
 * 后端：停用/删除前的历史 URL 仍需被识别并清理。
 *
 * @param options - 解析选项（本地 env / 测试 loader）
 * @returns 去重后的 publicBase 列表
 */
export async function getConfiguredPublicBases(
  options: StorageResolutionOptions = {},
): Promise<string[]> {
  const env = options.env ?? process.env;
  const bases = [nonEmpty(env.STORAGE_LOCAL_PUBLIC_BASE_URL, "/api/uploads")];
  try {
    const config = await loadStorageConfig(options.configLoader);
    warnedConfigUnavailable = false;
    for (const backend of config.backends) {
      try {
        bases.push(resolveBackendPublicBase(backend));
      } catch {
        // 历史脏配置不得阻断旧对象清理；跳过该后端
      }
    }
  } catch (error) {
    warnConfigUnavailable(error);
  }
  return [...new Set(bases)];
}
