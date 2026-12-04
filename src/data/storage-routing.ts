/**
 * 存储路由 DAL（issue #179）：scope → 后端绑定 + `storage.enabled` 总开关。
 *
 * 与 `storage-backends.ts`（后端 CRUD）分离仅为单文件 ≤500 行约束；两者同属
 * 存储配置 DAL，均 import "server-only"。写入后统一失效 registry 配置缓存。
 */
import "server-only";
import { eq } from "drizzle-orm";

import { getSetting, updateSettings } from "@/data/system-settings";
import { db } from "@/db";
import {
  storageRoutableScopeValues,
  storageScopeRoutes,
  type StorageRoutableScope,
} from "@/db/schema/storage-backends";
import {
  invalidateStorageConfigCache,
  type StorageBackendConfig,
  type StorageRoutingConfig,
} from "@/lib/storage/config";

import { listStorageBackends, type StorageBackendDTO } from "./storage-backends";

/** 存储总开关键（system_settings；不单独建表） */
export const STORAGE_ENABLED_KEY = "storage.enabled";

/** scope → 后端映射（未绑定为 null） */
export type StorageScopeRouteMap = Record<StorageRoutableScope, string | null>;

/**
 * 读取全部 scope 路由（未绑定为 null）。
 *
 * @returns 固定包含 4 个可路由 scope 的映射
 */
export async function getStorageScopeRoutes(): Promise<StorageScopeRouteMap> {
  const rows = await db
    .select({ scope: storageScopeRoutes.scope, backendId: storageScopeRoutes.backendId })
    .from(storageScopeRoutes);
  // 显式初始化全部可路由 scope：漏键由 StorageScopeRouteMap 类型强制（新增 scope 编译期报错）
  const routes: StorageScopeRouteMap = {
    "site-logo": null,
    avatar: null,
    document: null,
    diagnostics: null,
  };
  for (const row of rows) routes[row.scope] = row.backendId;
  return routes;
}

/**
 * 设置/解除 scope 路由（null 解除绑定）。
 *
 * @param scope - 可路由 scope
 * @param backendId - 后端 ID；null 解除
 * @throws Error scope 不在白名单（STORAGE_CONFIG_INVALID）
 */
export async function setStorageScopeRoute(
  scope: StorageRoutableScope,
  backendId: string | null,
): Promise<void> {
  if (!(storageRoutableScopeValues as readonly string[]).includes(scope)) {
    throw new Error("STORAGE_CONFIG_INVALID：未知 scope");
  }
  if (backendId === null) {
    await db.delete(storageScopeRoutes).where(eq(storageScopeRoutes.scope, scope));
  } else {
    const now = new Date();
    await db
      .insert(storageScopeRoutes)
      .values({ scope, backendId, updatedAt: now })
      .onConflictDoUpdate({
        target: storageScopeRoutes.scope,
        set: { backendId, updatedAt: now },
      });
  }
  invalidateStorageConfigCache();
}

/** 单条 scope 路由写入 */
export interface StorageScopeRouteEntry {
  scope: StorageRoutableScope;
  backendId: string | null;
}

/**
 * 批量写入 scope 路由（单事务；任一失败全部回滚）。
 *
 * @param entries - 待写入路由（1–4 条）
 * @throws Error scope 不在白名单（STORAGE_CONFIG_INVALID）
 */
export async function setStorageScopeRoutes(entries: StorageScopeRouteEntry[]): Promise<void> {
  const allowedScopes = new Set<string>(storageRoutableScopeValues);
  for (const { scope } of entries) {
    if (!allowedScopes.has(scope)) {
      throw new Error("STORAGE_CONFIG_INVALID：未知 scope");
    }
  }
  await db.transaction(async (tx) => {
    for (const { scope, backendId } of entries) {
      if (backendId === null) {
        await tx.delete(storageScopeRoutes).where(eq(storageScopeRoutes.scope, scope));
        continue;
      }
      const now = new Date();
      await tx
        .insert(storageScopeRoutes)
        .values({ scope, backendId, updatedAt: now })
        .onConflictDoUpdate({
          target: storageScopeRoutes.scope,
          set: { backendId, updatedAt: now },
        });
    }
  });
  invalidateStorageConfigCache();
}

/**
 * 读取存储总开关（缺键/非 "true" 一律关闭）。
 *
 * @returns 是否启用 DB 存储路由
 */
export async function getStorageMasterEnabled(): Promise<boolean> {
  return (await getSetting(STORAGE_ENABLED_KEY)) === "true";
}

/**
 * 写入存储总开关。
 *
 * @param enabled - 是否启用 DB 存储路由
 * @param updatedBy - 操作人（管理员）ID
 */
export async function setStorageMasterEnabled(enabled: boolean, updatedBy?: string): Promise<void> {
  await updateSettings({ [STORAGE_ENABLED_KEY]: enabled ? "true" : "false" }, updatedBy);
  invalidateStorageConfigCache();
}

/** DTO → 路由快照后端配置 */
function toBackendConfig(dto: StorageBackendDTO): StorageBackendConfig {
  return {
    id: dto.id,
    name: dto.name,
    provider: dto.provider,
    endpoint: dto.endpoint,
    region: dto.region,
    bucket: dto.bucket,
    publicBaseUrl: dto.publicBaseUrl,
    addressing: dto.addressing,
    enabled: dto.enabled,
    publicRead: dto.publicRead,
    updatedAt: dto.updatedAt.toISOString(),
  };
}

/**
 * 读取路由快照（registry 默认 loader；无密钥）。
 *
 * @returns 总开关 + 路由 + 后端配置
 */
export async function loadStorageRoutingConfig(): Promise<StorageRoutingConfig> {
  const [masterEnabled, routes, backends] = await Promise.all([
    getStorageMasterEnabled(),
    getStorageScopeRoutes(),
    listStorageBackends(),
  ]);
  const boundRoutes: StorageRoutingConfig["routes"] = {};
  for (const scope of storageRoutableScopeValues) {
    const backendId = routes[scope];
    if (backendId) boundRoutes[scope] = backendId;
  }
  return {
    masterEnabled,
    routes: boundRoutes,
    backends: backends.map(toBackendConfig),
  };
}
