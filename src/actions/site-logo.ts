/**
 * 站点 logo 上传/删除 Server Actions（issue #179）。
 *
 * 复用存储注册表与上传管道；logo 即时落库（不依赖站点组保存），
 * 旧对象仅在同 scope 前缀 + 已知公开基址时清理。
 */
"use server";

import { observeAuditWriteFailure } from "@/data/audit-logs";
import { getSetting } from "@/data/system-settings";
import { requireSensitiveAdmin } from "@/lib/auth/admin-action-guard";
import { describeStorageFailure } from "@/lib/storage/error-hints";
import { buildObjectKey, extractScopedKey } from "@/lib/storage/keys";
import { validateUpload } from "@/lib/storage/pipeline";
import {
  assertScopeEnabled,
  getConfiguredPublicBases,
  getScopeDef,
  resolveScopeDriver,
} from "@/lib/storage/registry";

import type { ActionResult } from "./action-result";
import { persistGroup } from "./system-settings-persist";

/** 站点 logo 存储键（与系统设置站点组映射一致） */
const SITE_LOGO_KEY = "site.logo";

/**
 * 清理旧站点 logo（替换/删除成功后调用）。
 *
 * 仅当旧 URL 解析出「site-logo scope + 已知公开基址」时才删除；失败仅告警。
 *
 * @param oldUrl - 写库前的旧 logo URL
 * @param currentUrl - 刚写入的 URL（相同则跳过）
 */
async function cleanupSiteLogo(oldUrl: string, currentUrl: string): Promise<void> {
  if (!oldUrl || oldUrl === currentUrl) return;
  try {
    const key = extractScopedKey(
      oldUrl,
      getScopeDef("site-logo"),
      await getConfiguredPublicBases(),
    );
    if (!key) return;
    const driver = await resolveScopeDriver("site-logo");
    await driver.deleteObject(key);
  } catch (error) {
    // 清理是尽力而为：绝不能把「已成功切换 logo」回滚成失败
    // 失败只观测，不把「已成功切换」回滚为失败
    observeAuditWriteFailure("site-logo:cleanup", error);
  }
}

/**
 * 站点 logo 存储异常 → 稳定错误响应（真实原因只进服务端日志）。
 *
 * @param error - 捕获的异常
 * @returns 失败 ActionResult（模糊文案）
 */
function toSiteLogoFailure(error: unknown): ActionResult<{ url: string }> {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[site-logo] 操作失败", { message });
  if (message.startsWith("STORAGE_MISCONFIGURED")) {
    return { ok: false, error: { code: "STORAGE_UNAVAILABLE", message: "存储服务未配置" } };
  }
  const hint = describeStorageFailure(message);
  if (hint) {
    return { ok: false, error: { code: "STORAGE_UNAVAILABLE", message: hint } };
  }
  return { ok: false, error: { code: "INTERNAL_ERROR", message: "操作失败，请重试" } };
}

/**
 * 校验 logo 入参形态（非文件直接拒绝）。
 *
 * @param file - 浏览器入参
 * @returns 错误结果或 null
 */
function validateSiteLogoFile(file: unknown): ActionResult<never> | null {
  if (file instanceof File) return null;
  return { ok: false, error: { code: "VALIDATION_ERROR", message: "请选择图片文件" } };
}

/**
 * 上传前置：文件形态 + 敏感管理员 + scope 校验。
 *
 * @param file - 浏览器选择的图片
 * @returns 校验后的 scope 与管道结果
 */
async function prepareSiteLogoUpload(file: File) {
  const fileError = validateSiteLogoFile(file);
  if (fileError) return fileError;

  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;

  assertScopeEnabled("site-logo");
  const scope = getScopeDef("site-logo");
  const validation = await validateUpload(scope, file);
  if (!validation.ok) {
    return { ok: false as const, error: { code: validation.code, message: validation.message } };
  }
  return { ok: true as const, data: { scope, validation } };
}

/**
 * 上传/替换站点 logo（管理员）。
 *
 * 流程：敏感管理员守卫 → scope 校验 → 存储写入 → 持久化 `site.logo` →
 * 清理旧对象；写库失败补偿删除新对象。
 *
 * @param file - 浏览器选择的图片（PNG/JPEG/WebP，≤2MB）
 * @returns 成功携带新 URL；失败携带稳定错误码
 */
export async function adminUploadSiteLogo(file: File): Promise<ActionResult<{ url: string }>> {
  const prepared = await prepareSiteLogoUpload(file);
  if (!prepared.ok || !prepared.data) return prepared;
  const { scope, validation } = prepared.data;

  let key = "";
  let persisted = false;
  try {
    const driver = await resolveScopeDriver("site-logo");
    key = buildObjectKey(scope, "site", validation.contentType);
    await driver.putObject(
      key,
      new Uint8Array(await file.arrayBuffer()),
      validation.contentType,
      scope.access,
    );
    const url = driver.publicUrl(key);
    const oldUrl = (await getSetting(SITE_LOGO_KEY)) ?? "";
    const outcome = await persistGroup("site", { [SITE_LOGO_KEY]: url });
    if (!outcome.ok) {
      await driver.deleteObject(key).catch(() => undefined);
      return outcome;
    }
    persisted = true;
    await cleanupSiteLogo(oldUrl, url);
    return { ok: true, data: { url } };
  } catch (error) {
    // 仅在持久化之前失败时补偿删除新对象；已落库的新 logo 不能删
    if (key && !persisted) {
      try {
        const driver = await resolveScopeDriver("site-logo");
        await driver.deleteObject(key);
      } catch {
        // 补偿删除尽力而为，不覆盖原始失败
      }
    }
    return toSiteLogoFailure(error);
  }
}

/**
 * 删除站点 logo（管理员）：清空 `site.logo` 并清理对象。
 *
 * @returns 成功 `{ url: "" }`
 */
export async function adminDeleteSiteLogo(): Promise<ActionResult<{ url: string }>> {
  const guard = await requireSensitiveAdmin();
  if (!guard.ok) return guard;

  try {
    const oldUrl = (await getSetting(SITE_LOGO_KEY)) ?? "";
    const outcome = await persistGroup("site", { [SITE_LOGO_KEY]: "" });
    if (!outcome.ok) return outcome;
    await cleanupSiteLogo(oldUrl, "");
    return { ok: true, data: { url: "" } };
  } catch (error) {
    return toSiteLogoFailure(error);
  }
}
