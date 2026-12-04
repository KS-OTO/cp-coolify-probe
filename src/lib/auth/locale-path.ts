/**
 * 拆分 locale 前缀：`/zh-HK/admin/users` → `{ localePrefix: "/zh-HK", rest: "/admin/users" }`。
 * 无 locale 前缀时 localePrefix 为空串。
 */
export function splitLocalePrefix(pathname: string): { localePrefix: string; rest: string } {
  const match = /^\/([A-Za-z]{2}(?:-[A-Za-z]{2,4})?)(?=\/|$)/.exec(pathname);
  if (!match) return { localePrefix: "", rest: pathname };
  return { localePrefix: match[0], rest: pathname.slice(match[0].length) || "/" };
}

/** 静态资源/System 路径判定：不参与业务拦截（构建产物、带扩展名的资源文件）。 */
export function isStaticAssetPath(rest: string): boolean {
  if (rest.startsWith("/_next/")) return true;
  const lastSegment = rest.slice(rest.lastIndexOf("/") + 1);
  // 末段含点视为文件（favicon.ico / robots.txt / manifest.webmanifest / og.png）
  return lastSegment.includes(".");
}
