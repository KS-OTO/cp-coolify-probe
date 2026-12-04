/**
 * 对象存储管理面的共享只读契约（客户端可安全导入；不含密钥/DB 运行时）。
 */
import type { StorageBackendDTO } from "@/data/storage-backends";
import type { StorageScopeRouteMap } from "@/data/storage-routing";

/** 管理端可配置 scope（与真实消费方一致；未接线 scope 不在列表） */
export const STORAGE_ADMIN_SCOPES = ["site-logo", "avatar", "document", "diagnostics"] as const;

/** 需要公共读的 scope（与 SCOPE_CATALOG.access === "public" 对齐） */
export const STORAGE_PUBLIC_SCOPES: readonly string[] = ["site-logo", "avatar"];

/** 管理端存储配置读取结果 */
export interface StorageAdminSettings {
  masterEnabled: boolean;
  backends: StorageBackendDTO[];
  routes: StorageScopeRouteMap;
  /** 当前管理员是否可执行写操作（2FA 策略门；缺省视为可写，兼容旧响应） */
  canManage?: boolean;
  /** 不可写原因（用于 UI 展示；当前仅 two-factor） */
  manageDisabledReason?: "two-factor" | null;
}
