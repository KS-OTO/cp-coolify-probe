/**
 * 对象存储管理 Server Actions（issue #179）。
 *
 * 直连存储 DAL（内部管理面 keep-internal）；鉴权、2FA、敏感操作限流与审计
 * 在本壳补齐。响应永不包含密钥明文/密文。
 */
"use server";

import { z } from "zod";

import {
  deleteStorageBackend,
  listStorageBackends,
  upsertStorageBackend,
  type StorageBackendDTO,
  type StorageBackendWriteInput,
} from "@/data/storage-backends";
import {
  getStorageMasterEnabled,
  getStorageScopeRoutes,
  setStorageMasterEnabled,
} from "@/data/storage-routing";
import { requireSensitiveAdmin } from "@/lib/auth/admin-action-guard";
import { requireAdminWithSession } from "@/lib/auth/guards";
import type { StorageAdminSettings } from "@/lib/storage/admin";

import type { ActionResult } from "./action-result";
import {
  adminSetStorageRoute as setStorageRouteAction,
  adminSetStorageRoutes as setStorageRoutesAction,
} from "./storage-routing-actions";
import { auditStorage, backendInputSchema, toStorageFailure } from "./storage-settings-support";
import { adminTestStorageBackend as testStorageBackendAction } from "./storage-test-action";

/**
 * 单 scope 路由写入（异步薄壳，保持 Server Action 合法导出）。
 *
 * @param input - 路由入参
 * @returns 路由结果
 */
export async function adminSetStorageRoute(input: unknown) {
  return setStorageRouteAction(input);
}

/**
 * 批量 scope 路由写入（异步薄壳）。
 *
 * @param input - 路由数组
 * @returns 路由结果
 */
export async function adminSetStorageRoutes(input: unknown) {
  return setStorageRoutesAction(input);
}

/**
 * 连接测试（异步薄壳）。
 *
 * @param input - 测试入参
 * @returns 测试结果
 */
export async function adminTestStorageBackend(input: unknown) {
  return testStorageBackendAction(input);
}

export async function adminGetStorageSettings(): Promise<ActionResult<StorageAdminSettings>> {
  const guard = await requireAdminWithSession();
  if (!guard.ok) return guard;
  try {
    const [masterEnabled, backends, routes] = await Promise.all([
      getStorageMasterEnabled(),
      listStorageBackends(),
      getStorageScopeRoutes(),
    ]);
    const { isTwoFactorRequired, isUserTwoFactorEnabled } =
      await import("@/lib/auth/two-factor-policy");
    const twoFactorRequired = await isTwoFactorRequired();
    const canManage = !twoFactorRequired || (await isUserTwoFactorEnabled(guard.session.user.id));
    return {
      ok: true,
      data: {
        masterEnabled,
        backends,
        routes,
        canManage,
        manageDisabledReason: canManage ? null : "two-factor",
      },
    };
  } catch (error) {
    return toStorageFailure(error);
  }
}

/** 表单 → DAL 写入入参（exactOptionalPropertyTypes：只带已提供字段） */
function toBackendWriteInput(data: z.infer<typeof backendInputSchema>): StorageBackendWriteInput {
  return {
    name: data.name,
    provider: data.provider,
    region: data.region,
    bucket: data.bucket,
    accessKeyId: data.accessKeyId,
    ...(data.id ? { id: data.id } : {}),
    ...(data.endpoint ? { endpoint: data.endpoint } : {}),
    ...(data.secret ? { secret: data.secret } : {}),
    // 空串是合法「清空公开基址」，不能按 truthy 丢弃（否则静默保留旧 CDN）
    ...(data.publicBaseUrl === undefined ? {} : { publicBaseUrl: data.publicBaseUrl }),
    ...(data.addressing ? { addressing: data.addressing } : {}),
    ...(data.enabled === undefined ? {} : { enabled: data.enabled }),
    ...(data.publicRead === undefined ? {} : { publicRead: data.publicRead }),
  };
}

export async function adminSaveStorageBackend(
  input: unknown,
): Promise<ActionResult<StorageBackendDTO>> {
  const parsed = backendInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "存储配置无效" } };
  }
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;
  try {
    if (parsed.data.id && parsed.data.enabled === false) {
      const routes = await getStorageScopeRoutes();
      const used: string[] = [];
      for (const [scope, backendId] of Object.entries(routes)) {
        if (backendId === parsed.data.id) used.push(scope);
      }
      if (used.length > 0) {
        return {
          ok: false,
          error: {
            code: "CONFLICT",
            message: `该存储桶仍被以下上传点使用：${used.join(", ")}`,
          },
        };
      }
    }
    const backend = await upsertStorageBackend(toBackendWriteInput(parsed.data));
    await auditStorage(parsed.data.id ? "update" : "create", backend.id, "保存对象存储桶", {
      provider: backend.provider,
      bucket: backend.bucket,
    });
    return { ok: true, data: backend };
  } catch (error) {
    return toStorageFailure(error);
  }
}

export async function adminDeleteStorageBackend(
  id: unknown,
): Promise<ActionResult<{ deleted: true }>> {
  const parsedId = z.string().trim().min(1).max(64).safeParse(id);
  if (!parsedId.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "存储桶 ID 无效" } };
  }
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;
  try {
    await deleteStorageBackend(parsedId.data);
    await auditStorage("delete", parsedId.data, "删除对象存储桶");
    return { ok: true, data: { deleted: true } };
  } catch (error) {
    return toStorageFailure(error);
  }
}

export async function adminSetStorageMaster(
  enabled: unknown,
): Promise<ActionResult<{ enabled: boolean }>> {
  const parsed = z.boolean().safeParse(enabled);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "开关值无效" } };
  }
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;
  try {
    await setStorageMasterEnabled(parsed.data, guard.session.user.id);
    await auditStorage("master", "storage", parsed.data ? "启用对象存储" : "停用对象存储");
    return { ok: true, data: { enabled: parsed.data } };
  } catch (error) {
    return toStorageFailure(error);
  }
}
