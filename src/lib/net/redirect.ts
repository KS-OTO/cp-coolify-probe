/**
 * 站内重定向目标校验（A-76 深链回跳 / 开放重定向纵深防线）。
 *
 * 背景（05-security P2-10 / 03-frontend F-10）：登录回跳 `redirectTo` 若不加
 * 校验即可被用作钓鱼外跳（`https://evil.test/x`、`//evil.test/x`、`/\evil.test`）。
 * 本模块是唯一口径：**仅允许站内绝对路径**（以单 `/` 开头、无协议相对形态、
 * 无控制字符），生产端（proxy 深链捕获 / ProtectedBoundary 踢出）与消费端
 * （登录页读取 `?redirectTo=`）共用。
 */

/**
 * 站内路径白名单：`/` 开头且第二段不是 `/` 或 `\`（浏览器会把 `/\evil.com`
 * 归一为 `//evil.com` 协议相对跳转），仅允许可见字符（拦 `\n`/`\r`/`\t`/NUL
 * 与响应头注入）。
 */
const INTERNAL_PATH_RE = /^\/(?!\/|\\)[\u0020-\u007e\u00a0-\uffff]*$/u;

/**
 * 判断重定向目标是否为安全的站内绝对路径。
 *
 * @param target - 候选目标（如 `?redirectTo=` 值或当前 pathname+search）
 * @returns 仅当为站内路径（可含 query）时 true
 */
export function isSafeInternalRedirect(target: string | null | undefined): boolean {
  if (!target) return false;
  return INTERNAL_PATH_RE.test(target);
}

/**
 * 组装带深链回跳参数的登录页 URL（非法/缺失目标静默省略参数）。
 *
 * @param signInPath - 登录页站内路径（如 `/zh-CN/auth/sign-in`）
 * @param target - 期望登录后回跳的站内路径（pathname + search）
 * @returns 拼接 `?redirectTo=`（仅站内路径）后的登录页 URL
 */
export function appendRedirectParam(signInPath: string, target: string | null | undefined): string {
  if (typeof target !== "string" || !isSafeInternalRedirect(target)) return signInPath;
  return `${signInPath}?redirectTo=${encodeURIComponent(target)}`;
}
