/**
 * 存储对象键工具：生成、安全校验、归属解析。
 *
 * 键形态：`{scope 路径}/{ownerId}/{nanoid}.{ext}`（服务端生成，绝不信任客户端文件名）。
 * 归属解析用于「更换/删除头像后清理旧对象」：仅当 URL 命中已知 publicBase
 * 且键位于本 scope + 本 owner 前缀之下才返回键，否则返回 null（拒绝删除）。
 */
import { nanoid } from "nanoid";

import type { StorageScopeDef } from "./types";

/** Content-Type → 对象键扩展名映射（键必须带扩展名，便于 /api/uploads 路由判定 Content-Type） */
export const EXT_BY_CONTENT_TYPE: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** 对象键段合法字符集（字母数字与 . _ -） */
const KEY_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * 校验对象键安全性（防路径穿越与非法字符）。
 *
 * 规则：非空；不以 `/` 开头或结尾；不含 `..` 与反斜杠；按 `/` 分段后
 * 至少三级（scope/owner/文件）且每段仅含 `[A-Za-z0-9._-]`。
 *
 * @param key - 待校验的对象键
 * @throws Error 键非法时抛出（调用方转为 400 语义）
 */
export function assertSafeObjectKey(key: string): void {
  const segments = key.split("/");
  const wellFormed =
    key.length > 0 &&
    !key.startsWith("/") &&
    !key.endsWith("/") &&
    !key.includes("\\") &&
    !key.includes("..") &&
    segments.length >= 3 &&
    segments.every((segment) => KEY_SEGMENT_PATTERN.test(segment));
  if (!wellFormed) {
    throw new Error(`非法对象键：${JSON.stringify(key.slice(0, 32))}`);
  }
}

/**
 * 生成对象键：`{scope 路径}/{ownerId}/{nanoid}.{ext}`。
 *
 * @param scope - 存储范围声明（取 pathTemplate）
 * @param ownerId - 资源归属用户/组织 ID
 * @param contentType - 已校验的 Content-Type（映射扩展名，未知类型抛错）
 * @returns 完整对象键
 * @throws Error 未知 Content-Type
 */
export function buildObjectKey(
  scope: StorageScopeDef,
  ownerId: string,
  contentType: string,
): string {
  const ext = EXT_BY_CONTENT_TYPE[contentType];
  if (!ext) {
    throw new Error(`未知 Content-Type：${contentType}`);
  }
  const basePath = scope.pathTemplate.replace("{ownerId}", ownerId);
  return `${basePath}/${nanoid(21)}.${ext}`;
}

/**
 * 从存储 URL 解析归属键（删除旧对象前的安全检查）。
 *
 * 仅当 URL 以某个已知 publicBase 开头，且解析出的键位于
 * 「本 scope 路径 + 本 owner」前缀之下时返回键；否则返回 null（拒绝删除）。
 *
 * @param url - users.image 中存储的完整 URL（或站点相对路径）
 * @param scope - 存储范围声明
 * @param ownerId - 期望的归属 ID
 * @param publicBases - 已注册驱动的 publicBase 列表（不含末尾斜杠）
 * @returns 归属匹配的键；不匹配返回 null
 */
export function extractOwnedKey(
  url: string,
  scope: StorageScopeDef,
  ownerId: string,
  publicBases: readonly string[],
): string | null {
  const bases = [...publicBases, ""].map((base) => base.replace(/\/+$/, ""));
  for (const base of bases) {
    const prefix = base === "" ? "/" : `${base}/`;
    if (!url.startsWith(prefix)) continue;
    const key = base === "" ? url.slice(1) : url.slice(prefix.length);
    try {
      assertSafeObjectKey(key);
    } catch {
      continue;
    }
    const ownerPrefix = `${scope.pathTemplate.replace("{ownerId}", ownerId)}/`;
    if (key.startsWith(ownerPrefix)) {
      return key;
    }
    return null;
  }
  return null;
}

/**
 * 从存储 URL 解析无 owner 的共享 scope 键（如站点 logo）。
 *
 * 与 {@link extractOwnedKey} 同口径，只校验「已知 publicBase + 本 scope 路径
 * 前缀 + 键形态安全」，不要求用户归属。
 *
 * @param url - 设置中保存的完整 URL 或站点相对路径
 * @param scope - 无 `{ownerId}` 的 scope 声明
 * @param publicBases - 已注册驱动的 publicBase 列表
 * @returns 归属本 scope 的键；不匹配返回 null
 */
export function extractScopedKey(
  url: string,
  scope: StorageScopeDef,
  publicBases: readonly string[],
): string | null {
  const bases = [...publicBases, ""].map((base) => base.replace(/\/+$/, ""));
  for (const base of bases) {
    const prefix = base === "" ? "/" : `${base}/`;
    if (!url.startsWith(prefix)) continue;
    const key = base === "" ? url.slice(1) : url.slice(prefix.length);
    try {
      assertSafeObjectKey(key);
    } catch {
      continue;
    }
    return key.startsWith(`${scope.pathTemplate}/`) ? key : null;
  }
  return null;
}
