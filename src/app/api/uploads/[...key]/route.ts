/**
 * 本地存储对象读取端点（GET /api/uploads/{key}，仅服务 local 驱动对象）。
 *
 * - 键安全：assertSafeObjectKey 校验（非法键 400；穿越/绝对路径一律拒绝）
 * - scope fail-closed（A-26）：键必须命中 SCOPE_CATALOG 前缀；未登记 scope
 *   直接 404（不触达文件系统）
 * - access=public（avatar/org-logo/content-*）：immutable 一年强缓存
 *   （键含 Nano ID，内容唯一）
 * - access=presign（document，A-26）：须授权读者（属主本人或 admin；会话
 *   优先、回落 Bearer API Key，见 resolveObjectReader）；未认证 404、已认证
 *   他人 403；命中恒 `cache-control: no-store`，绝不缓存私有字节
 * - Content-Type：按键扩展名判定（白名单内），未知扩展名 octet-stream
 * - s3 驱动对象不经本路由（public 走平台 CDN 直链；presign 走 presignGet），
 *   404 兜底
 */
import { resolveObjectReader } from "@/actions/uploads";
import { createLocalDriver } from "@/lib/storage/drivers/local";
import { assertSafeObjectKey } from "@/lib/storage/keys";
import { isScopePubliclyReadable, resolveScopeByObjectKey } from "@/lib/storage/registry";
import type { StorageScopeDef } from "@/lib/storage/types";

/** 强制动态执行：对象字节反映存储当前状态 */
export const dynamic = "force-dynamic";

/** 扩展名 → Content-Type（与 keys.EXT_BY_CONTENT_TYPE 对齐；pdf=私有文档，仅授权读取命中） */
const CONTENT_TYPE_BY_EXT: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

/** 错误响应统一不缓存（404/403 不得驻留共享缓存） */
const NO_STORE_HEADERS = { "cache-control": "no-store" } as const;

/** 键安全校验失败 → 400 INVALID_KEY */
function invalidKey(): Response {
  return Response.json({ error: "INVALID_KEY" }, { status: 400, headers: NO_STORE_HEADERS });
}

/** 对象不存在/不可见 → 404 NOT_FOUND（未知 scope 与私有对象未授权共用，不泄露存在性） */
function notFound(): Response {
  return Response.json({ error: "NOT_FOUND" }, { status: 404, headers: NO_STORE_HEADERS });
}

/**
 * 按模板从键段中取属主段。
 *
 * @param pathTemplate - scope 路径模板（含 `{ownerId}` 占位）
 * @param segments - 键路径段
 * @returns 属主 ID；模板无占位或段缺失 → null
 */
function ownerIdOf(pathTemplate: string, segments: string[]): string | null {
  const index = pathTemplate.split("/").indexOf("{ownerId}");
  if (index < 0) return null;
  return segments[index] ?? null;
}

/**
 * presign scope 读取授权门（A-26：路由侧私有读拒绝语义）。
 *
 * @param request - 请求对象（headers 供读取者解析）
 * @param scope - 反查命中的 scope 声明（access=presign）
 * @param segments - 键路径段
 * @returns null=放行；否则拒绝响应（未认证/无属主段 404；已认证他人 403，
 * 均 no-store）
 */
async function denyPrivateRead(
  request: Request,
  scope: StorageScopeDef,
  segments: string[],
): Promise<Response | null> {
  const reader = await resolveObjectReader(request.headers, segments.join("/"));
  if (!reader) return notFound();
  const ownerId = ownerIdOf(scope.pathTemplate, segments);
  if (!ownerId) return notFound();
  if (!reader.isAdmin && reader.userId !== ownerId) {
    return Response.json({ error: "FORBIDDEN" }, { status: 403, headers: NO_STORE_HEADERS });
  }
  return null;
}

/**
 * 组装成功响应字节流。
 *
 * @param bytes - 对象字节
 * @param key - 对象键（按扩展名判定 Content-Type）
 * @param publiclyReadable - public scope → immutable 强缓存；presign 恒 no-store
 * @returns 200 响应
 */
function objectResponse(bytes: Uint8Array, key: string, publiclyReadable: boolean): Response {
  const ext = (key.split(".").pop() ?? "").toLowerCase();
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": CONTENT_TYPE_BY_EXT[ext] ?? "application/octet-stream",
      "cache-control": publiclyReadable ? "public, max-age=31536000, immutable" : "no-store",
    },
  });
}

/**
 * GET /api/uploads/{scope}/{ownerId}/{file}
 *
 * @param request - 请求对象（presign scope 经 headers 解析读取者）
 * @param params - 路由段（key 各级目录）
 * @returns 对象字节流（public：immutable；presign：恒 no-store）；
 * 400 非法键；404 非法 scope/对象不存在/私有未授权；403 私有已认证他人
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string[] }> },
): Promise<Response> {
  const { key: segments } = await params;
  const key = segments.join("/");

  try {
    assertSafeObjectKey(key);
  } catch {
    return invalidKey();
  }

  const scope = resolveScopeByObjectKey(key);
  if (!scope) {
    // A-26：键不属于任何已登记 scope → fail-closed，读盘之前拒绝
    return notFound();
  }

  const publiclyReadable = isScopePubliclyReadable(scope);
  if (!publiclyReadable) {
    const denial = await denyPrivateRead(request, scope, segments);
    if (denial) return denial;
  }

  const driver = createLocalDriver();
  let bytes: Uint8Array | null = null;
  try {
    bytes = driver.readObject ? await driver.readObject(key) : null;
  } catch {
    // 键字符集已先行校验；此处兜底驱动二次校验（越根/文件系统异常按非法键拒绝）
    return invalidKey();
  }
  if (!bytes) return notFound();

  return objectResponse(bytes, key, publiclyReadable);
}
