import "server-only";
import { z } from "zod";

import { getStorageBackendConnection, type StorageBackendDTO } from "@/data/storage-backends";
import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { requireAdminWithSession } from "@/lib/auth/guards";
import type { StorageBackendRuntimeConfig } from "@/lib/storage/config";
import { describeStorageFailure } from "@/lib/storage/error-hints";
import { STORAGE_ADDRESSING_VALUES, STORAGE_PROVIDER_VALUES } from "@/lib/storage/provider-presets";
import { getScopeDef } from "@/lib/storage/registry";
import type { StorageDriver } from "@/lib/storage/types";
import { resolveClientIp } from "@/lib/utils/ip";

import type { ActionResult } from "./action-result";

/**
 * 稳定错误映射（真实原因只进服务端日志）。
 *
 * @param error - 捕获的异常
 * @returns 稳定 ActionResult
 */
export function toStorageFailure(error: unknown): ActionResult<never> {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[storage-settings] 操作失败", { message });
  return mapStorageFailure(message);
}

/**
 * 已记录错误 → 稳定 ActionResult（单点映射，避免多 return 结构）。
 *
 * @param message - 服务端真实错误
 * @returns 稳定错误结果
 */
export function mapStorageFailure(message: string): ActionResult<never> {
  const mappings: Array<{ match: (value: string) => boolean; result: ActionResult<never> }> = [
    {
      // 可执行的配置纠错（OSS 公开域名误填 S3 Endpoint）：保留详情帮助修正
      match: (value) => value.includes("公开访问域名不能使用 S3 Endpoint"),
      result: {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: message.replace(/^STORAGE_CONFIG_INVALID：/, ""),
        },
      },
    },
    {
      match: (value) => value.startsWith("STORAGE_CONFIG_INVALID") || value === "SECRET_REQUIRED",
      result: { ok: false, error: { code: "VALIDATION_ERROR", message: "存储配置无效" } },
    },
    {
      match: (value) => value === "STORAGE_BACKEND_IN_USE",
      result: { ok: false, error: { code: "CONFLICT", message: "该存储桶仍被上传点使用" } },
    },
    {
      match: (value) => value === "STORAGE_BACKEND_NOT_FOUND",
      result: { ok: false, error: { code: "NOT_FOUND", message: "存储桶不存在" } },
    },
    {
      match: (value) => value.startsWith("STORAGE_SECRET_DECRYPT_FAILED"),
      result: {
        ok: false,
        error: { code: "STORAGE_UNAVAILABLE", message: "密钥不可用，请重新录入" },
      },
    },
    {
      match: (value) => value.includes("STORAGE_CREDENTIALS_KEY is not set"),
      result: {
        ok: false,
        error: { code: "STORAGE_UNAVAILABLE", message: "存储主密钥未配置，请联系运维" },
      },
    },
  ];
  return (
    mappings.find((mapping) => mapping.match(message))?.result ?? {
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "操作失败，请重试" },
    }
  );
}

/**
 * 写存储管理审计（不含密钥）。
 *
 * @param action - 动作标识
 * @param targetId - 目标 ID
 * @param summary - 摘要
 * @param metadata - 附加元数据
 */
export async function auditStorage(
  action: string,
  targetId: string,
  summary: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  try {
    const guard = await requireAdminWithSession();
    const user = guard.ok ? guard.session.user : undefined;
    await writeOperationAudit({
      action: "system.update",
      resource: "storage",
      targetId,
      summary,
      userId: user?.id,
      userName: user?.name ?? undefined,
      actorRole: user?.role,
      ip:
        resolveClientIp(await import("next/headers").then(({ headers }) => headers())) ?? undefined,
      status: "success",
      ...(metadata ? { metadata: { action, ...metadata } } : { metadata: { action } }),
    });
  } catch (error) {
    const { observeAuditWriteFailure } = await import("@/data/audit-logs");
    observeAuditWriteFailure(`storage-settings:${action}`, error);
  }
}

/** 测试连接入参（草稿无需 id；已保存桶 secret 留空则用库内密钥） */
export interface TestStorageInput {
  id?: string | undefined;
  provider: StorageBackendRuntimeConfig["provider"];
  endpoint?: string | undefined;
  region: string;
  bucket: string;
  accessKeyId: string;
  secret?: string | undefined;
  publicBaseUrl?: string | undefined;
  addressing?: StorageBackendRuntimeConfig["addressing"] | undefined;
  /** 是否允许对象级公开读（public scope 依赖） */
  publicRead?: boolean | undefined;
}

/**
 * 解析测试用运行时配置：已保存且未填新密钥时复用库内解密配置。
 *
 * @param input - 测试入参
 * @returns 运行时配置
 * @throws Error 已存桶缺失/草稿缺密钥
 */
export async function resolveTestConfig(
  input: TestStorageInput,
): Promise<StorageBackendRuntimeConfig> {
  if (input.id && !input.secret) {
    const saved = await getStorageBackendConnection(input.id);
    if (!saved) throw new Error("STORAGE_BACKEND_NOT_FOUND");
    return saved;
  }
  if (!input.secret) throw new Error("SECRET_REQUIRED");
  return {
    id: input.id ?? "draft",
    provider: input.provider,
    endpoint: input.endpoint ?? "",
    region: input.region,
    bucket: input.bucket,
    accessKeyId: input.accessKeyId,
    secretAccessKey: input.secret,
    publicBaseUrl: input.publicBaseUrl ?? null,
    addressing: input.addressing ?? "auto",
    publicRead: input.publicRead ?? false,
  };
}

/**
 * 连接测试错误 → 可展示消息。
 *
 * 探针自身已产出中文可执行文案（预签名/公开读/删除）；其余底层错误经
 * `describeStorageFailure` 识别后替换，避免把英文 SDK 原文直接抛给管理员。
 *
 * @param error - 捕获的异常
 * @returns 截断后的展示文案
 */
export function toTestMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "连接失败";
  const probeLocalized = /^(预签名读取失败|公开读取失败|探针对象删除失败)/.test(raw);
  return (probeLocalized ? raw : (describeStorageFailure(raw) ?? raw)).slice(0, 300);
}

/**
 * 公开读探针请求头：携带站点 Referer。
 *
 * COS/OSS 常启用防盗链白名单并拒绝空 Referer，服务端探测需模拟真实页面来源。
 *
 * @returns fetch init（未配置站点域名时仅限制重定向）
 */
function publicProbeInit(): RequestInit {
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.BETTER_AUTH_URL;
  return siteUrl ? { redirect: "manual", headers: { Referer: siteUrl } } : { redirect: "manual" };
}

/**
 * 写探针对象 → 预签名读回 → 删除；公开基址显式配置时追加匿名读。
 *
 * 公开场景（`checkPublic`）同时使用 `access=public` 写入，覆盖率真实上传
 * 路径的 ACL 分支——否则测试只验证私有写入，无法发现「对象存储拒绝公开读
 * ACL」一类配置问题（issue #179 线上复现）。
 *
 * @param driver - 存储驱动
 * @param key - 探针键
 * @param checkPublic - 是否校验公开读（并写入 public ACL）
 */
export async function probeStorageRoundTrip(
  driver: StorageDriver,
  key: string,
  checkPublic: boolean,
): Promise<void> {
  await driver.putObject(
    key,
    new TextEncoder().encode("ok"),
    "text/plain",
    checkPublic ? "public" : "presign",
  );
  const response = await fetch(driver.presignGet(key, 60), { redirect: "manual" });
  if (!response.ok) {
    throw new Error(`预签名读取失败（HTTP ${response.status}）：请检查桶配置、密钥与网络连通性`);
  }
  const publicUrl = driver.publicUrl(key);
  if (checkPublic && /^https?:\/\//i.test(publicUrl)) {
    const publicResponse = await fetch(publicUrl, publicProbeInit());
    if (!publicResponse.ok) {
      throw new Error(
        `公开读取失败（HTTP ${publicResponse.status}）：公开访问域名不可匿名读取。` +
          "请确认桶已开启公共读、关闭「阻止公共访问」，或改用可公开访问的 CDN/自定义域名",
      );
    }
  }
  try {
    await driver.deleteObject(key);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`探针对象删除失败：${detail}`, { cause: error });
  }
}

/**
 * 校验批量路由目标（存在/启用/公开 scope 的公共读能力与基址）。
 *
 * @param entries - 路由条目
 * @param backends - 后端列表
 * @returns 错误文案或 null
 */
export function validateRouteTargets(
  entries: Array<{ scope: Parameters<typeof getScopeDef>[0]; backendId: string | null }>,
  backends: StorageBackendDTO[],
): string | null {
  const backendMap = new Map(backends.map((backend) => [backend.id, backend]));
  for (const entry of entries) {
    if (!entry.backendId) continue;
    const target = backendMap.get(entry.backendId);
    if (!target || !target.enabled) return "目标存储后端不存在或未启用";
    if (getScopeDef(entry.scope).access === "public") {
      if (!target.publicRead) {
        return `「${target.name}」未开启公开读；头像/站点 Logo 需桶支持公共读（OSS 须关闭「阻止公共访问」）`;
      }
      if (!target.publicBaseUrl?.trim()) {
        return "公开上传点必须配置公开访问基址";
      }
    }
  }
  return null;
}

/** 后端写入入参（secret 为空表示保留现有密文） */
export const backendInputSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(100),
  provider: z.enum(STORAGE_PROVIDER_VALUES),
  endpoint: z.string().trim().max(512).optional(),
  region: z.string().trim().min(1).max(64),
  bucket: z.string().trim().min(1).max(128),
  accessKeyId: z.string().trim().min(1).max(256),
  secret: z.string().trim().max(512).optional(),
  publicBaseUrl: z.string().trim().max(512).optional(),
  addressing: z.enum(STORAGE_ADDRESSING_VALUES).optional(),
  enabled: z.boolean().optional(),
  publicRead: z.boolean().optional(),
});
