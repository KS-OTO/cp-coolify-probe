/**
 * 版本文件读写纯函数（发布链路）
 *
 * @remarks
 * `@see docs/requirements/version-management.md` §7.1
 *
 * 版本文件集合固定为两项，发布提交**只允许**改动这两者（防注入闸门）：
 * - `version.json`：版本号唯一来源（SSoT）
 * - `package.json`：`version` 字段由发布流程同步（禁止人工双写，US-7）
 */

/** 版本号唯一来源文件（仓库根） */
export const VERSION_FILE = "version.json";

/** 需同步 `version` 字段的包描述文件 */
export const PACKAGE_FILE = "package.json";

/** 发布提交允许改动的文件白名单 */
export const RELEASE_ALLOWED_FILES: string[] = [VERSION_FILE, PACKAGE_FILE];

/** 版本文件写入结果 */
export type WriteResult = { ok: true; content: string } | { ok: false; reason: string };

/**
 * 校验发布提交的改动文件集合是否越界。
 *
 * @param files - 暂存区文件名列表（相对仓库根，`/` 分隔）
 * @returns 合法时返回 `{ ok: true }`，越界时返回越界文件清单
 */
export function assertVersionOnlyChanges(
  files: string[],
): { ok: true } | { ok: false; unexpected: string[] } {
  const unexpected = files.filter((file) => !RELEASE_ALLOWED_FILES.includes(file));
  return unexpected.length === 0 ? { ok: true } : { ok: false, unexpected };
}

/**
 * 生成 `version.json` 内容（统一 2 空格缩进 + 结尾换行，避免格式漂移）。
 *
 * @param version - 目标版本（纯数值三段）
 * @returns 文件内容
 */
export function renderVersionFile(version: string): string {
  return `${JSON.stringify({ version }, null, 2)}\n`;
}

/**
 * 以最小改动方式重写 `package.json` 的顶层 `version` 字段。
 *
 * @remarks
 * 采用逐行文本替换而非 `JSON.parse` + `JSON.stringify`：后者会重排字段顺序、
 * 破坏 Oxfmt 的 package.json 字段排序规则，制造大量无意义 diff。
 *
 * @param source - 原始文件内容
 * @param version - 目标版本（纯数值三段）
 * @returns 成功返回替换后的内容；未命中或命中多处时返回失败原因
 */
export function applyVersionToPackageJson(source: string, version: string): WriteResult {
  const pattern = /^( {2}"version": ")[^"]*(",?)$/gm;
  const matched = source.match(pattern);
  if (matched?.length !== 1) {
    return {
      ok: false,
      reason: `package.json 顶层 version 字段定位失败（命中 ${matched?.length ?? 0} 处）`,
    };
  }
  return { ok: true, content: source.replace(pattern, `$1${version}$2`) };
}
