import { notFound, redirect } from "next/navigation";

import { Organization } from "@/components/auth/organization/organization";
import { ORGANIZATION_SLUG_PREFIX, organizationPlugin } from "@/lib/auth/organization-plugin";
import { ssoPlugin } from "@/lib/auth/sso-plugin";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * 合法视图段（官方 organization 插件 viewPaths.organization：
 * settings / people / teams / roles）。模块加载期取一次，与客户端
 * AuthProvider 注册的插件同源。
 *
 * teams / roles 随 `organization-plugin.tsx` 的 `SERVER_ALIGNED_DEFAULTS`
 * （`teams: true` + `dynamicAccessControl.enabled: true`）一并放行；
 * 组件层仍会按解析后的插件选项二次过滤（见 `organization.tsx`）。
 */
const SUPPORTED_VIEWS: Record<string, true> = {
  settings: true,
  people: true,
  teams: true,
  roles: true,
};

/**
 * 已启用的组织视图：官方 viewPaths 全量（settings/people/teams/roles）。
 * 若未来关闭 teams / dynamicAccessControl，必须同时移除此处白名单，
 * 避免命中组件抛错或空白页。
 */
const EXTENSION_VIEWS = (ssoPlugin().organizationTabs ?? []).map((tab) => tab.path);

const VALID_VIEWS = new Set<string>([
  ...Object.values(organizationPlugin().viewPaths?.organization ?? {}).filter(
    (value): value is string => typeof value === "string" && Object.hasOwn(SUPPORTED_VIEWS, value),
  ),
  ...EXTENSION_VIEWS,
]);

/** 默认视图（裸 @slug 段缺视图时补齐） */
const DEFAULT_VIEW = organizationPlugin().viewPaths?.organization?.settings ?? "settings";

/**
 * 解析 catch-all 段（A-44 / A-83）。
 *
 * 合法形态**只有两种**（其余一律 404，含 `@acme/settings/extra` 这类多余段，
 * 以及把视图段误当 slug 的 `settings/extra`）：
 * 1. `[view]` → 无 slug 形态：数据源为 session 的 active organization
 *    （`organizationSlug` 三态里的 `undefined`，A-44 的「`/organization/settings`
 *    显示 active org」）；
 * 2. `[@slug, view]` → 路由 slug 形态：首段必须带 `@` 前缀（A-83），
 *    第二段必须是合法视图段。
 *
 * @param segments - catch-all 段
 * @returns 视图段与目标路径的纠正信息；非法返回 null
 */
function parseSegments(segments: string[]): { view: string } | null {
  if (segments.length === 1) {
    const [view] = segments;
    return view !== undefined && VALID_VIEWS.has(view) ? { view } : null;
  }
  if (segments.length !== 2) return null;
  const [first, view] = segments;
  const rawSlug = first === undefined ? "" : decodeURIComponent(first);
  const slug = rawSlug.slice(ORGANIZATION_SLUG_PREFIX.length);
  // @ 前缀缺失 = 把视图段当 slug（A-44 原缺陷），必须拒绝
  if (
    !rawSlug.startsWith(ORGANIZATION_SLUG_PREFIX) ||
    slug.length === 0 ||
    view === undefined ||
    !VALID_VIEWS.has(view)
  ) {
    return null;
  }
  return { view };
}

/**
 * 组织管理路由（官方 `<Organization>` shell）。
 *
 * 支持两种形态（同一 catch-all 路由，避免同级双动态段冲突）：
 * - `/{locale}/dashboard/organization/settings` → 当前激活组织
 * - `/{locale}/dashboard/organization/@acme/settings` → 路由 slug 指定的组织
 *
 * 组织 slug 由 `AuthDataProvider` 从 pathname 解析后注入
 * `organizationPlugin({ slug })`（官方约定：路由是组织数据的显式来源，
 * 不以 session.activeOrganization 作为权限依据）；本页只负责**路由契约**：
 * 段数与 `@` 前缀校验（A-83）+ `/@acme` 缺视图段时补齐为 settings（A-44）。
 */
export default async function OrganizationPage({
  params,
}: {
  params: Promise<{ locale: string; segments: string[] }>;
}) {
  const { locale, segments } = await params;
  const parsed = parseSegments(segments ?? []);

  if (!parsed) {
    // `/@acme`（只有 slug 没有视图段）→ 纠正到 `/@acme/settings`，其余 404
    const single = segments?.length === 1 ? decodeURIComponent(segments[0] ?? "") : "";
    if (
      single.startsWith(ORGANIZATION_SLUG_PREFIX) &&
      single.length > ORGANIZATION_SLUG_PREFIX.length
    ) {
      const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
      redirect(
        `/${safeLocale}/dashboard/organization/${encodeURIComponent(single)}/${DEFAULT_VIEW}`,
      );
    }
    notFound();
  }

  return <Organization path={parsed.view} />;
}
