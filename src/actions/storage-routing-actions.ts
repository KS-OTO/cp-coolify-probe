"use server";

import { z } from "zod";

import { listStorageBackends } from "@/data/storage-backends";
import { setStorageScopeRoute, setStorageScopeRoutes } from "@/data/storage-routing";
import { storageRoutableScopeValues } from "@/db/schema/storage-backends";
import { requireSensitiveAdmin } from "@/lib/auth/admin-action-guard";

import type { ActionResult } from "./action-result";
import { auditStorage, toStorageFailure, validateRouteTargets } from "./storage-settings-support";

/** 单 scope 路由入参 */
const routeInputSchema = z.object({
  scope: z.enum(storageRoutableScopeValues),
  backendId: z.string().trim().min(1).max(64).nullable(),
});

/** 批量路由入参：一次鉴权/限流，避免 4 个 scope 触发敏感动作 3 次/10s 上限 */
const routesInputSchema = z.array(routeInputSchema).min(1).max(4);

/**
 * 更新单个 scope 路由。
 *
 * @param input - scope + backendId/null
 * @returns 成功回传写入的路由
 */
export async function adminSetStorageRoute(
  input: unknown,
): Promise<ActionResult<{ scope: string; backendId: string | null }>> {
  const parsed = routeInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "路由配置无效" } };
  }
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;
  try {
    if (parsed.data.backendId) {
      const targetError = validateRouteTargets([parsed.data], await listStorageBackends());
      if (targetError) {
        return { ok: false, error: { code: "VALIDATION_ERROR", message: targetError } };
      }
    }
    await setStorageScopeRoute(parsed.data.scope, parsed.data.backendId);
    await auditStorage("route", parsed.data.scope, "更新对象存储路由", {
      backendId: parsed.data.backendId,
    });
    return { ok: true, data: parsed.data };
  } catch (error) {
    return toStorageFailure(error);
  }
}

/**
 * 批量保存 scope 路由（单次敏感动作 + 单事务）。
 *
 * @param input - `[{ scope, backendId }]`（1–4 条）
 * @returns 成功回传写入的路由
 */
export async function adminSetStorageRoutes(
  input: unknown,
): Promise<ActionResult<{ routes: Array<{ scope: string; backendId: string | null }> }>> {
  const parsed = routesInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "路由配置无效" } };
  }
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;
  try {
    const backends = await listStorageBackends();
    const targetError = validateRouteTargets(parsed.data, backends);
    if (targetError) {
      return { ok: false, error: { code: "VALIDATION_ERROR", message: targetError } };
    }
    await setStorageScopeRoutes(parsed.data);
    for (const entry of parsed.data) {
      await auditStorage("route", entry.scope, "更新对象存储路由", {
        backendId: entry.backendId,
      });
    }
    return { ok: true, data: { routes: parsed.data } };
  } catch (error) {
    return toStorageFailure(error);
  }
}
