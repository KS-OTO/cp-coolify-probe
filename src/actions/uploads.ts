/**
 * 头像上传/删除 Server Actions（issue #90 P1）+ 私有对象读取编排（A-26）。
 *
 * - uploadAvatarAction：校验（魔数三道防线）→ 存储写入 → better-auth
 *   update-user 通道写 `users.image`（SEC-9 钩子 + 审计自动生效）→ 旧对象清理
 * - deleteAvatarAction：image 置 null → 旧对象清理
 * - resolveObjectReader / readScopedObjectAction / purgeUserStorageObjects：
 *   presign scope 的读取者解析、授权读取与用户注销清理（A-26）
 *
 * 一致性补偿（#90 验收项）：写库失败即删除新对象（不留孤儿）；写库成功后
 * 删除旧对象（仅限「同 scope + 同 owner」归属键，extractOwnedKey 拒绝外部 URL）。
 */
"use server";

import { headers } from "next/headers";
import { after } from "next/server";

import { z } from "zod";

import { getUserById } from "@/data/users";
import { auth } from "@/lib/auth";
import { verifyApiKeyForRequest } from "@/lib/auth/api-key-server-plugin";
import { requireUserWithSession } from "@/lib/auth/guards";
import { resolveClientIp } from "@/lib/net/client-ip";
import { logWarn } from "@/lib/observability/log";
import { SlidingWindowRateLimiter } from "@/lib/rate-limit";
import { resolveRequestId } from "@/lib/request-context";
import { describeStorageFailure } from "@/lib/storage/error-hints";
import { assertSafeObjectKey, buildObjectKey, extractOwnedKey } from "@/lib/storage/keys";
import { validateUpload } from "@/lib/storage/pipeline";
import {
  assertScopeEnabled,
  getConfiguredPublicBases,
  getScopeDef,
  isScopePubliclyReadable,
  resolveScopeByObjectKey,
  resolveScopeDriver,
} from "@/lib/storage/registry";
import type { StorageDriver, StorageScopeDef } from "@/lib/storage/types";

/**
 * 响应后写告警日志：优先 Next `after`（响应发出后执行），避免阻塞 Server
 * Action 返回；无请求上下文（单测直调）时退回微任务。
 *
 * @param message - 事件描述（不含敏感值）
 * @param payload - 结构化上下文（不含凭据）
 */
function warnLater(message: string, payload: unknown): void {
  const write = () => logWarn("uploads", message, payload);
  try {
    after(write);
  } catch {
    queueMicrotask(write);
  }
}

/** 头像上传结果（url 供 better-auth-ui avatar.upload 直接返回给 useUpdateUser） */
export type AvatarUploadResult =
  | { ok: true; data: { url: string } }
  | { ok: false; error: { code: string; message: string } };

/** 上传入参校验：必须是 File 对象（内容三道防线由管道负责） */
const AvatarUploadSchema = z.custom<File>((value) => value instanceof File, {
  message: "请选择要上传的文件",
});

/** 每用户上传限流：6 次/分钟（内存滑动窗；多实例部署需换共享存储，当前单实例部署可接受） */
const uploadLimiter = new SlidingWindowRateLimiter(6, 60_000);

/**
 * 测试专用：重置上传限流状态（仅测试可调用）。
 *
 * @remarks "use server" 文件导出必须为 async 函数（框架约束）。
 */
export async function __resetUploadsLimiterForTests(): Promise<void> {
  uploadLimiter.reset();
}

/**
 * 清理旧头像对象。
 *
 * 必须在写库**前**读取旧 URL 并作为参数传入：写库后再回查 `users.image`
 * 只会得到新值，旧对象会永久残留（对抗审计 G 组 P0，2026-11-25）。
 *
 * 仅当旧 URL 解析出「avatar scope + 本 owner」归属键时才删除；清理失败仅
 * 告警不阻断（对象孤儿可由平台生命周期规则兜底，见 #90 一致性设计）。
 *
 * @param userId - 会话用户 ID
 * @param oldUrl - 写库前的头像 URL（空串表示无旧对象）
 */
async function cleanupOldAvatar(userId: string, oldUrl: string): Promise<void> {
  if (!oldUrl) return;
  try {
    const oldKey = extractOwnedKey(
      oldUrl,
      getScopeDef("avatar"),
      userId,
      await getConfiguredPublicBases(),
    );
    if (!oldKey) return;
    const driver = await resolveScopeDriver("avatar");
    await driver.deleteObject(oldKey).catch((error: unknown) => {
      warnLater("旧头像对象清理失败", { userId, key: oldKey, error });
    });
  } catch (error) {
    warnLater("旧头像清理检查失败", { userId, error });
  }
}

/**
 * 读取当前头像 URL（清理旧对象的入参）。
 *
 * 读失败只告警不阻断：旧对象清理是尽力而为，读不到就跳过，不能因此让一次
 * 已成功的上传/删除失败（G 组审计「清理检查异常仍成功」即此语义）。
 *
 * @param userId - 会话用户 ID
 * @returns 当前头像 URL；读取失败或无头像时为空串
 */
async function readCurrentAvatarUrl(userId: string): Promise<string> {
  try {
    return (await getUserById(userId))?.image ?? "";
  } catch (error) {
    warnLater("读取当前头像失败，跳过旧对象清理", { userId, error });
    return "";
  }
}

/**
 * 清理上传失败留下的新对象（尽力而为，失败仅告警）。
 *
 * @param userId - 用户 ID
 * @param key - 已写入的对象键（空串表示未写入）
 */
async function cleanupFailedUpload(userId: string, key: string): Promise<void> {
  if (!key) return;
  try {
    const driver = await resolveScopeDriver("avatar");
    await driver.deleteObject(key);
  } catch (cleanupError) {
    warnLater("异常路径补偿删除失败", { userId, key, error: cleanupError });
  }
}

/**
 * 将上传异常映射为稳定错误响应（服务端记录真实原因，客户端只拿模糊文案）。
 *
 * @param userId - 用户 ID
 * @param error - 捕获的异常
 * @returns 失败结果
 */
function toAvatarUploadFailure(userId: string, error: unknown): AvatarUploadResult {
  const message = error instanceof Error ? error.message : String(error);
  console.error("[uploads] 头像上传失败", { userId, message });
  if (message.startsWith("STORAGE_MISCONFIGURED")) {
    return { ok: false, error: { code: "STORAGE_UNAVAILABLE", message: "存储服务未配置" } };
  }
  if (message.startsWith("STORAGE_SECRET_DECRYPT_FAILED")) {
    return {
      ok: false,
      error: { code: "STORAGE_UNAVAILABLE", message: "存储密钥不可用，请联系管理员重新录入" },
    };
  }
  const hint = describeStorageFailure(message);
  if (hint) {
    return { ok: false, error: { code: "STORAGE_UNAVAILABLE", message: hint } };
  }
  return { ok: false, error: { code: "INTERNAL_ERROR", message: "上传失败，请重试" } };
}

/** 准备阶段失败响应（避免与成功响应的 `ok: true` 变体混淆） */
type AvatarUploadFailure = Extract<AvatarUploadResult, { ok: false }>;

/** 准备阶段结果：成功携带后续编排所需上下文，失败直接是客户端响应 */
type AvatarUploadPreparation =
  | { ok: true; userId: string; scope: StorageScopeDef; contentType: string }
  | AvatarUploadFailure;

/**
 * 头像上传前置校验：入参 → 会话 → 限流 → scope → 文件管道。
 *
 * @param file - 浏览器选择的图片文件
 * @returns 成功携带 userId/scope/contentType；失败直接返回稳定错误响应
 */
async function prepareAvatarUpload(file: File): Promise<AvatarUploadPreparation> {
  const parsed = AvatarUploadSchema.safeParse(file);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "请选择要上传的文件" } };
  }

  const guard = await requireUserWithSession();
  if (!guard.ok) return guard;
  const userId = guard.session.user.id;

  if (!uploadLimiter.allow(`avatar:${userId}`)) {
    return { ok: false, error: { code: "RATE_LIMITED", message: "上传过于频繁，请稍后再试" } };
  }

  assertScopeEnabled("avatar");
  const scope = getScopeDef("avatar");
  const validation = await validateUpload(scope, file);
  if (!validation.ok) {
    return { ok: false, error: { code: validation.code, message: validation.message } };
  }
  return { ok: true, userId, scope, contentType: validation.contentType };
}

/**
 * 上传头像：校验 → 存储 → 写库 → 旧对象清理。
 *
 * @param file - 浏览器选择的图片文件（已由客户端 resizeAvatar 预压缩）
 * @returns 成功携带存储 URL；失败携带稳定错误码与模糊文案
 */
export async function uploadAvatarAction(file: File): Promise<AvatarUploadResult> {
  const prepared = await prepareAvatarUpload(file);
  if (!prepared.ok) return prepared;
  const { userId, scope, contentType } = prepared;

  let key = "";
  try {
    const driver = await resolveScopeDriver("avatar");
    key = buildObjectKey(scope, userId, contentType);
    await driver.putObject(
      key,
      new Uint8Array(await file.arrayBuffer()),
      contentType,
      scope.access,
    );

    const url = driver.publicUrl(key);
    // 旧 URL 必须在写库前读取：写库后回查只会得到新值（G 组 P0）
    const previousUrl = await readCurrentAvatarUrl(userId);
    try {
      await auth.api.updateUser({ body: { image: url }, headers: await headers() });
    } catch {
      // 写库失败：补偿删除新对象，不留孤儿（#90 一致性验收项）
      await driver.deleteObject(key).catch((error: unknown) => {
        warnLater("补偿删除失败", { userId, key, error });
      });
      return { ok: false, error: { code: "INTERNAL_ERROR", message: "头像更新失败，请重试" } };
    }

    await cleanupOldAvatar(userId, previousUrl);
    return { ok: true, data: { url } };
  } catch (error) {
    await cleanupFailedUpload(userId, key);
    return toAvatarUploadFailure(userId, error);
  }
}

/**
 * 删除头像：image 置 null（走 update-user 通道，SEC-9/审计生效）后清理对象。
 *
 * @returns 成功 `{ ok: true }`；失败携带稳定错误码
 */
export async function deleteAvatarAction(): Promise<AvatarUploadResult> {
  const guard = await requireUserWithSession();
  if (!guard.ok) return guard;
  const userId = guard.session.user.id;

  // 旧 URL 必须在置空之前读取（G 组 P0）
  const previousUrl = await readCurrentAvatarUrl(userId);
  try {
    await auth.api.updateUser({ body: { image: null }, headers: await headers() });
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "头像删除失败，请重试" } };
  }

  await cleanupOldAvatar(userId, previousUrl);
  return { ok: true, data: { url: "" } };
}

/** better-auth getSession 会话响应最小结构（对齐 guards 做法，避免绑定泛型推断） */
interface SessionUserResponse {
  user?: { id?: string; role?: string } | undefined;
}

/** 私有对象读取结果（presign URL 或同路由回退路径） */
export type ScopedReadResult =
  | { ok: true; url: string }
  | { ok: false; error: { code: string; message: string } };

/** 私有对象读取入参（形状非法 → VALIDATION_ERROR；键非法 → NOT_FOUND fail-closed） */
const ScopedReadSchema = z.object({ key: z.string() });

/** presign GET 有效期（秒，A-26） */
const PRESIGN_TTL_SECONDS = 300;

/** API Key 通道读取权限（W4 冻结契约的 requiredPermission） */
const UPLOADS_ACCESS_PERMISSION = "uploads.access";

/** Authorization 头 Bearer 方案前缀 */
const BEARER_PREFIX = "Bearer ";

/** 对象读取者身份（会话或 API Key 主体；API Key 恒非 admin） */
type ObjectReader = { userId: string; isAdmin: boolean };

/**
 * Bearer API Key 回落通道读取者解析（W4 冻结契约 `verifyApiKeyForRequest`，
 * 权限 `uploads.access`；校验异常按失败 fail-closed）。
 *
 * @param authorization - `Authorization` 头原始值（可为 null）
 * @returns API Key 主体身份；非 Bearer 方案/空令牌/校验失败 → null
 */
async function resolveApiKeyReader(authorization: string | null): Promise<ObjectReader | null> {
  if (!authorization?.startsWith(BEARER_PREFIX)) return null;
  const apiKey = authorization.slice(BEARER_PREFIX.length).trim();
  if (!apiKey) return null;
  const verified = await verifyApiKeyForRequest(apiKey, UPLOADS_ACCESS_PERMISSION).catch(
    () => null,
  );
  if (!verified?.ok) return null;
  // 组织 Key 暂停消费（未完成租户作用域前不得代表平台用户读取对象）。
  if (verified.principal.configId === "organization") return null;
  return { userId: verified.principal.userId, isAdmin: false };
}

/**
 * rule-data 对象读取者：better-auth App JWT → users.id。
 *
 * 仅对 `rule-data/` 前缀启用；失败一律 null（路由按 404 模糊处理）。
 *
 * @param requestHeaders - 原始请求头
 * @returns 本地用户 ID；未认证/未映射 → null
 */
async function resolveRuleDataAppReader(requestHeaders: Headers): Promise<ObjectReader | null> {
  const authorization = requestHeaders.get("authorization");
  if (!authorization?.startsWith(BEARER_PREFIX)) return null;
  const { authenticateAppRequest, createDefaultAppAuthDeps, extractBearerToken } =
    await import("@/extensions/internal/rule-data/app-auth");
  const deps = createDefaultAppAuthDeps();
  try {
    const app = await authenticateAppRequest({
      ...deps,
      bearerToken: extractBearerToken(authorization),
      deviceId: requestHeaders.get("x-device-id"),
      clientIp: resolveClientIp(requestHeaders) ?? null,
      userAgent: requestHeaders.get("user-agent") ?? null,
      requestId: resolveRequestId(requestHeaders) ?? null,
      // 读取鉴权不写登录审计；对象读取本身由路由/业务侧审计。
      audit: async () => undefined,
    });
    return { userId: app.userId, isAdmin: false };
  } catch {
    return null;
  }
}

/**
 * 解析对象读取者（A-26：presign scope 的授权入口）。
 *
 * 会话优先（better-auth `getSession`，解析异常按无会话 fail-closed）；无会话
 * 回落 Bearer API Key 通道（`uploads.access` 权限；API Key 主体恒
 * `isAdmin: false`，admin 仅来自会话 role）；`rule-data/` 键再回落 better-auth
 * App JWT。全部失败时返回 null，由调用方决定拒绝语义。
 *
 * @param requestHeaders - 请求头（cookie 会话或 `Authorization: Bearer ...`）
 * @param objectKey - 目标对象键（用于判断是否允许 App JWT 通道）
 * @returns 读取者 `{ userId, isAdmin }`；无法解析 → null
 */
export async function resolveObjectReader(
  requestHeaders: Headers,
  objectKey?: string,
): Promise<ObjectReader | null> {
  const session = (await auth.api
    .getSession({ headers: requestHeaders })
    .catch(() => null)) as SessionUserResponse | null;
  const userId = session?.user?.id;
  if (userId) {
    return { userId, isAdmin: session?.user?.role === "admin" };
  }
  const apiKeyReader = await resolveApiKeyReader(requestHeaders.get("authorization"));
  if (apiKeyReader) return apiKeyReader;
  if (objectKey?.startsWith("rule-data/")) {
    return resolveRuleDataAppReader(requestHeaders);
  }
  return null;
}

/** 统一拒绝载荷（私有读：不泄露键/对象存在性） */
function scopedNotFound(): ScopedReadResult {
  return { ok: false, error: { code: "NOT_FOUND", message: "对象不存在或不可读" } };
}

/**
 * presign scope 归属放行门（属主或 admin）。
 *
 * @param scope - 反查命中的 scope 声明（access=presign）
 * @param key - 已校验的对象键
 * @param reader - 已认证的读取者
 * @returns null=放行；否则统一拒绝载荷（模板无 `{ownerId}` fail-closed
 * NOT_FOUND；已认证他人 FORBIDDEN）
 */
function scopedOwnershipDenial(
  scope: StorageScopeDef,
  key: string,
  reader: ObjectReader,
): ScopedReadResult | null {
  const ownerIndex = scope.pathTemplate.split("/").indexOf("{ownerId}");
  const ownerId = ownerIndex >= 0 ? key.split("/")[ownerIndex] : undefined;
  if (!ownerId) return scopedNotFound();
  if (!reader.isAdmin && reader.userId !== ownerId) {
    return { ok: false, error: { code: "FORBIDDEN", message: "无权读取该对象" } };
  }
  return null;
}

/** 读取授权上下文（键、scope、读取者）：通过后由调用方决定 public/presign 出口 */
interface ScopedReadAuthorization {
  key: string;
  scope: StorageScopeDef;
  reader: ObjectReader;
}

/**
 * 私有对象读取的入参校验与授权（键安全 → scope 反查 → 读取者解析）。
 *
 * @param input - 未知入参（期望 `{ key: string }`）
 * @returns 授权上下文；任一步失败返回统一拒绝/校验错误载荷
 */
async function authorizeScopedRead(
  input: unknown,
): Promise<ScopedReadAuthorization | ScopedReadResult> {
  const parsed = ScopedReadSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "对象键不合法" } };
  }
  const key = parsed.data.key;
  try {
    assertSafeObjectKey(key);
  } catch {
    return scopedNotFound();
  }
  const scope = resolveScopeByObjectKey(key);
  if (!scope) return scopedNotFound();
  const reader = await resolveObjectReader(await headers(), key);
  if (!reader) return scopedNotFound();
  return { key, scope, reader };
}

/**
 * 生成私有对象读 URL：优先 presign；local 驱动回退同路径路由。
 *
 * @param driver - scope 绑定驱动
 * @param key - 已授权对象键
 * @returns 可读 URL
 */
function presignOrFallback(driver: StorageDriver, key: string): ScopedReadResult {
  try {
    return { ok: true, url: driver.presignGet(key, PRESIGN_TTL_SECONDS) };
  } catch {
    // local 驱动无预签名能力：回退同路径路由（GET 端点按同一授权规则出字节）
    return { ok: true, url: `/api/uploads/${key}` };
  }
}

/**
 * 私有 scope 对象读取编排（A-26：presign scope 的用户侧读取入口）。
 *
 * 流程：zod 入参 → 键安全校验 → scope 反查（未登记 fail-closed）→ 读取者
 * 解析（未认证统一 NOT_FOUND）→ public scope 直接 publicUrl / presign scope
 * 归属放行（属主或 admin；已认证他人 → FORBIDDEN）→ `presignGet(key, 300)`；
 * local 驱动无预签名能力时回退同路径 `/api/uploads/{key}`（路由侧以同一
 * 授权规则二次校验后出字节，绝不缓存）。
 *
 * @remarks "use server" 文件导出必须为 async 函数（框架约束）；本函数同时
 * 可作 Server Action 由客户端调用，亦可服务端直接 await。
 * @param input - 未知入参（期望 `{ key: string }`）
 * @returns 成功携带可读 URL；失败携带稳定错误码（NOT_FOUND/FORBIDDEN/
 * VALIDATION_ERROR/STORAGE_UNAVAILABLE）
 */
export async function readScopedObjectAction(input: unknown): Promise<ScopedReadResult> {
  const authorized = await authorizeScopedRead(input);
  if ("ok" in authorized) return authorized;
  const { key, scope, reader } = authorized;

  let driver: StorageDriver;
  try {
    driver = await resolveScopeDriver(scope.id);
  } catch {
    return { ok: false, error: { code: "STORAGE_UNAVAILABLE", message: "存储服务未配置" } };
  }
  if (isScopePubliclyReadable(scope)) {
    return { ok: true, url: driver.publicUrl(key) };
  }

  const denial = scopedOwnershipDenial(scope, key, reader);
  if (denial) return denial;
  return presignOrFallback(driver, key);
}
