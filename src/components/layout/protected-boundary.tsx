"use client";

import { useRouter, usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { useAuth, useSession } from "@better-auth-ui/react";
import { useLocale } from "next-intlayer";

import { getUserBanned } from "@/lib/auth/session-user";
import { appendRedirectParam } from "@/lib/net/redirect";

/** 会话查询的 queryKey 前缀（官方 sessionOptions.queryKey 顶层段，见 session-hydration.ts） */
const AUTH_QUERY_KEY = ["auth"] as const;

/**
 * 受保护区客户端鉴权边界（第二层防线，issue #73；A-43 事件驱动改造）。
 *
 * dashboard/admin 的服务端 layout 守卫仅在整页加载 / RSC 请求时执行；会话
 * 中途死亡（主动登出、cookie 过期、他处登出、被封禁）后，客户端路由缓存仍
 * 可能渲染受保护外壳——软导航不重跑服务端守卫。本边界裁决：
 *
 * - **不再每次软导航无条件 invalidate 会话查询**（A-43/F-08：pathname effect
 *   使每次导航一次 get-session，抵消请求级种子收益）。挂载即信服务端——本
 *   请求的 layout 守卫刚以 `resolveCallerFromSession` 完成 DB 实时裁决
 * - 他处登出/封禁/过期的感知改由**事件驱动**：窗口 focus / 页面
 *   visibilitychange（回到前台）时失效会话查询强制重校验；本机显式登出由
 *   官方 useSignOut mutation 自行 invalidate ["auth"]（无需本组件参与）
 * - 会话查询 pending → 渲染固定骨架（防闪烁；正常加载时布局守卫已经
 *   HydrationBoundary 播种，骨架仅覆盖重校验往返窗口）
 * - `session === null` → 清请求外残留查询缓存（用户态数据防同机串用户）
 *   → `router.replace(/{locale}/auth/sign-in?redirectTo=<当前站内路径>)`
 *   （A-76 深链回跳，`appendRedirectParam` 仅允许站内路径）+ `router.refresh()`
 *   （清 RSC 缓存，避免后退/软导航复活后台外壳）
 * - session 存在但 `user.banned === true` → 同 null 处理（服务端已实时复核
 *   banned，本分支覆盖「停留页面期间被封禁且尚未 focus 重校验」的展示层兜底）
 * - session 有效 → 渲染 children
 *
 * locale 经 next-intlayer `useLocale()` 从组件上下文取（与 SidebarLayout
 * 同源），保证跳转落点带当前语言前缀。
 *
 * @param props - 组件属性
 * @param props.children - 受保护的页面内容
 * @returns 边界裁决结果（骨架 / null / children）
 */
export function ProtectedBoundary({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { locale } = useLocale();
  const { authClient } = useAuth();
  const { data: session, isPending } = useSession(authClient);

  useEffect(() => {
    // 事件驱动重校验：回到前台（focus/visibility）说明用户「在使用」，
    // 此刻是感知他处登出/封禁的最低代价时机；hidden 时不发请求
    const refreshSession = () => {
      if (document.visibilityState === "hidden") return;
      void queryClient.invalidateQueries({ queryKey: AUTH_QUERY_KEY });
    };
    window.addEventListener("focus", refreshSession);
    document.addEventListener("visibilitychange", refreshSession);
    return () => {
      window.removeEventListener("focus", refreshSession);
      document.removeEventListener("visibilitychange", refreshSession);
    };
  }, [queryClient]);

  // 客户端 user 类型不含 server additionalFields（banned）——经 unknown 窄化
  // 安全读取（与服务端 layout 守卫同一工具函数，语义一致）
  const user = (session as { user?: unknown } | null | undefined)?.user;
  const kicked = !isPending && (session == null || getUserBanned(user));

  useEffect(() => {
    if (!kicked) return;
    // 会话已死：先清用户态查询缓存（同浏览器「另一用户」登录后不得读到
    // 上一用户的缓存数据），再离开受保护段
    queryClient.clear();
    // A-76：深链回跳——当前受保护路径（含 query）作为 redirectTo（仅站内，
    // appendRedirectParam 内置校验），登录成功后由登录页消费
    const currentTarget = `${pathname}${window.location.search}`;
    router.replace(appendRedirectParam(`/${locale}/auth/sign-in`, currentTarget));
    // refresh：清受保护段的 RSC 缓存，后退/后续软导航不再复活后台外壳
    router.refresh();
  }, [kicked, locale, pathname, queryClient, router]);

  if (isPending) {
    return (
      <div
        data-testid="protected-boundary-skeleton"
        className="flex flex-1 flex-col gap-4 p-4 md:p-6"
        aria-busy="true"
      >
        <div className="h-8 w-48 motion-safe:animate-pulse rounded bg-muted" />
        <div className="grid gap-4 md:grid-cols-3">
          <div className="h-28 motion-safe:animate-pulse rounded-lg bg-muted" />
          <div className="h-28 motion-safe:animate-pulse rounded-lg bg-muted" />
          <div className="h-28 motion-safe:animate-pulse rounded-lg bg-muted" />
        </div>
        <div className="h-64 motion-safe:animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }
  // 跳转进行中不渲染任何受保护内容（下一次渲染即离开本布局）
  if (kicked) return null;
  return children;
}
