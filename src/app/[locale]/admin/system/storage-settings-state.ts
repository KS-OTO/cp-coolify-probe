"use client";

import { useCallback, useEffect, useState } from "react";

import { toast } from "sonner";

import { adminGetStorageSettings } from "@/actions/storage-settings";
import type { StorageScopeRouteMap } from "@/data/storage-routing";
import type { StorageAdminSettings } from "@/lib/storage/admin";
import { displayText } from "@/lib/text";

/** 页面 Action 包装签名（错误码 + 本地化成功/失败文案） */
export type RunStorageAction = (
  operation: () => Promise<{
    ok: boolean;
    error?: { code?: string; message?: string } | null;
  }>,
  success: string,
  failure?: string,
) => Promise<boolean>;

const ERROR_CONTENT_KEYS: Record<string, string> = {
  VALIDATION_ERROR: "errorValidation",
  STORAGE_UNAVAILABLE: "errorStorage",
  RATE_LIMITED: "errorRateLimited",
  FORBIDDEN: "errorForbidden",
  NOT_FOUND: "errorNotFound",
  CONFLICT: "errorConflict",
};

/**
 * 错误码 → 本地化文案（冲突/存储错误保留服务端详情）。
 *
 * @param error - Action 错误
 * @param content - 字典
 * @returns 展示文案
 */
// oxlint-disable-next-line complexity -- 映射含冲突/存储详情分支
export function storageErrorMessage(
  error: { code?: string; message?: string } | null | undefined,
  content: Record<string, unknown>,
): string {
  const fallback = displayText(content.errorUnknown ?? content.saveFailed);
  const key = error?.code ? ERROR_CONTENT_KEYS[error.code] : undefined;
  if (!key) return error?.message ?? fallback;
  const localized = displayText(content[key] ?? fallback);
  const detail = error?.code === "CONFLICT" || error?.code === "STORAGE_UNAVAILABLE";
  return detail && error.message ? `${localized}：${error.message}` : localized;
}

/**
 * 计算后端被哪些 scope 使用。
 *
 * @param routes - scope 路由
 * @returns backendId → scopes
 */
export function computeUsedScopes(routes: StorageScopeRouteMap): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [scope, backendId] of Object.entries(routes)) {
    if (!backendId) continue;
    const list = map.get(backendId) ?? [];
    list.push(scope);
    map.set(backendId, list);
  }
  return map;
}

/**
 * 计算存储状态横幅（路由失效/未测试）。
 *
 * @param data - 管理面数据
 * @param routes - scope 路由
 * @returns broken/untested
 */
export function computeStorageStatus(
  data: StorageAdminSettings,
  routes: StorageScopeRouteMap,
): { broken: boolean; untested: boolean } {
  const backends = new Map(data.backends.map((backend) => [backend.id, backend]));
  let broken = false;
  let untested = false;
  for (const backendId of Object.values(routes)) {
    if (!backendId) continue;
    const backend = backends.get(backendId);
    if (!backend || !backend.enabled) broken = true;
    if (backend && backend.lastTestStatus !== "success") untested = true;
  }
  return { broken, untested };
}

/**
 * 存储设置加载 + Action 运行器（从页面组件拆出以控制复杂度）。
 *
 * @param content - 字典
 * @returns 数据/路由/错误/忙碌态与 load/run
 */
export function useStorageSettingsLoader(content: Record<string, unknown>) {
  const [data, setData] = useState<StorageAdminSettings | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [routes, setRoutes] = useState<StorageScopeRouteMap | null>(null);

  const load = useCallback(async () => {
    setError(false);
    const result = await adminGetStorageSettings().catch(() => null);
    if (!result?.ok || !result.data) {
      setError(true);
      return;
    }
    setData(result.data);
    setRoutes(result.data.routes);
  }, []);

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- 首屏异步加载；setState 在 await 之后
    void load();
  }, [load]);

  const run = useCallback<RunStorageAction>(
    async (operation, success, failure) => {
      setBusy(true);
      try {
        const result = await operation();
        if (!result.ok) {
          await load();
          const mapped = storageErrorMessage(result.error, content);
          toast.error(failure ? `${failure}：${mapped}` : mapped);
          return false;
        }
        toast.success(success);
        await load();
        return true;
      } catch {
        toast.error(failure ?? displayText(content.errorUnknown));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [content, load],
  );

  return { data, setData, error, busy, routes, setRoutes, load, run };
}
