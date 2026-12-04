import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { dehydrate, HydrationBoundary } from "@tanstack/react-query";

import { viewPaths } from "@better-auth-ui/core";
import { ensureSessionServer, sessionOptionsServer } from "@better-auth-ui/core/server";

import { PreferencesSettings } from "@/app/[locale]/dashboard/settings/preferences/preferences-settings";
import { ApiKeys } from "@/components/auth/api-key/api-keys";
import { PhoneNumberCard } from "@/components/auth/phone/phone-number-card";
import { RecentLogins } from "@/components/auth/settings/security/recent-logins";
import { Settings } from "@/components/auth/settings/settings";
import { auth } from "@/lib/auth";
import { getCachedSession } from "@/lib/auth/cached-session";
import { oauthProviderPlugin } from "@/lib/auth/oauth-provider-plugin";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { getQueryClient } from "@/lib/auth/query-client";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";
import { asRecord } from "@/lib/json";
import { appendRedirectParam } from "@/lib/net/redirect";

/**
 * 官方 Settings 视图路径（viewPaths.settings：account / security）
 * + 插件贡献的设置页（organizationPlugin → organizations）。
 *
 * @remarks 插件 viewPaths 在模块加载时通过 `declare module` 扩展类型，
 * 运行时以插件工厂返回值为准（与客户端 AuthProvider 注册的插件同源）。
 */
const OFFICIAL_SETTINGS_PATHS = [
  ...Object.values(asRecord(viewPaths.settings)),
  ...Object.values(asRecord(organizationPlugin().viewPaths?.settings)),
  ...Object.values(asRecord(oauthProviderPlugin().viewPaths?.settings)),
].filter((value): value is string => typeof value === "string");

/**
 * 业务定制视图路径（官方无对应 viewPath，由本路由直接渲染组件）。
 *
 * @remarks 与 `../settings-tabs-nav.tsx` 的 `BUSINESS_SETTINGS_SEGMENTS` 一一对应：
 * 前者是 Tab 展示来源，这里是渲染体白名单——新增业务段需同步改两处。
 */
const CUSTOM_SETTINGS_PATHS = ["preferences", "api-keys", "phone"] as const;

/** 全部合法 settings 路径（官方 + 定制） */
const VALID_SETTINGS_PATHS = new Set<string>([
  ...OFFICIAL_SETTINGS_PATHS,
  ...CUSTOM_SETTINGS_PATHS,
]);

/**
 * 按路由段选择渲染体。
 *
 * - `preferences` / `api-keys`：业务定制段，官方无对应组件，直接渲染业务组件
 *   （A-75 起 `preferences` 静态路由已删除，本分支是其唯一渲染路径，不再是死代码）
 * - 其余（account / security / organizations）：官方 `Settings` 统一分派，
 *   `hideNav` 关闭其自带 Tab 栏，改用布局层 `SettingsTabsNav` 的五段统一 Tab
 *
 * @param path - 已通过白名单校验的路由段
 * @returns 对应渲染体 JSX
 */
function renderSettingsView(path: string) {
  if (path === "phone") return <PhoneNumberCard />;
  if (path === "preferences") return <PreferencesSettings />;
  if (path === "api-keys") return <ApiKeys />;
  return <Settings path={path} hideNav />;
}

/**
 * 设置组动态路由页（U08，官方 better-auth-ui 全量接入）。
 *
 * - `account` / `security` / `organizations`：官方 Settings 视图（非法路径 404）
 * - `preferences`：业务定制偏好页（语言 / 时区）
 * - `api-keys`：API Key 管理（A-68：唯一自助入口；apiKeyPlugin 的 securityCard
 *   只是安全页快捷入口，本路由不再新增第三处入口）
 *
 * SSR 模式（官方 Next.js 集成规范）：
 * - 服务端校验会话并脱水 QueryClient，未登录在 HTML 发出前重定向
 * - `HydrationBoundary` 将脱水状态传入客户端，子组件 hooks 首帧免 loading
 *
 * 鉴权（登录 + banned）由父布局 `dashboard/layout.tsx` 统一守卫，
 * 本页负责会话脱水与路径白名单。
 *
 * @param props - 路由属性
 * @param props.params - 路由参数（locale + path）
 * @returns 设置页内容
 */
export default async function SettingsPathPage({
  params,
}: {
  params: Promise<{ locale: string; path: string }>;
}) {
  const { locale, path } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;

  if (!VALID_SETTINGS_PATHS.has(path)) {
    notFound();
  }

  const queryClient = getQueryClient();
  const requestHeaders = await headers();

  // F1 多角色审查：父布局（dashboard/layout.tsx）守卫已调 getCachedSession
  // （React.cache 请求级缓存）——此处复用命中结果，避免同请求内第二次
  // auth.api.getSession（会话表往返）；命中后种子化 QueryClient（["auth",
  // "getSession"] 与官方 sessionOptions 同 key），客户端 hydration 首帧免 loading
  const cachedSession = await getCachedSession();
  let session = cachedSession;
  if (cachedSession) {
    queryClient.setQueryData(
      sessionOptionsServer(auth, { headers: requestHeaders }).queryKey,
      cachedSession,
    );
  } else {
    session = await ensureSessionServer(queryClient, auth, {
      headers: requestHeaders,
    });
  }

  if (!session) {
    // A-76：官方 AuthProvider 的 redirectTo 是读取 window.location.search 的 getter，
    // 故 ?redirectTo= 深链参数会被登录流程消费（早期「官方不消费该参数」的断言已过期）
    redirect(
      appendRedirectParam(
        `/${safeLocale}/auth/sign-in`,
        `/${safeLocale}/dashboard/settings/${path}`,
      ),
    );
  }

  // A-70：最近登录是 Server Component，不能作为客户端 SecuritySettings 的 JSX child
  //（Next 限制），因此挂在路由层、官方 Settings 之后，且只在安全段渲染
  const showRecentLogins = path === viewPaths.settings.security;

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      {renderSettingsView(path)}
      {showRecentLogins ? <RecentLogins /> : null}
    </HydrationBoundary>
  );
}
