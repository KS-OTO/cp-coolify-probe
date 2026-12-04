import type { ReactNode } from "react";

import { dehydrate, HydrationBoundary } from "@tanstack/react-query";

import { StopImpersonating } from "@/components/auth/admin/stop-impersonating";
import { ProtectedBoundary } from "@/components/layout/protected-boundary";
import SidebarLayout from "@/components/layout/SidebarLayout";
import { getBarAnnouncement } from "@/data/content";
import { guardLayoutSession } from "@/lib/auth/layout-session";
import { getQueryClient } from "@/lib/auth/query-client";
import { getUserRole } from "@/lib/auth/session-user";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * Dashboard 布局（L03）— 鉴权守卫。
 *
 * - 未登录 / 被禁用（banned）/ 角色被禁用 / 用户已删除 → 重定向登录页
 *   （红线 10 + 裁决 §9.1-3：banned/role 经 guards.resolveCallerFromSession
 *   以 **DB 实时值** 裁决，不受会话快照窗口影响；
 *   展示层仍用 seedSessionQuery 的会话响应，权限判定不读快照）
 * - 角色仅用于 SidebarLayout 的菜单过滤（非 admin 隐藏后台入口）
 *
 * 重定向按当前页面语言加前缀（`/zh-CN/auth/sign-in`），避免未加前缀链接
 * 被 intlayerProxy 按 cookie 语言重定向导致的语言跳变。深链回跳 `redirectTo`
 * 由 proxy 的 pending-cookie 注入（A-76，服务端布局无法获知当前 pathname，
 * Next 16 RSC 不暴露请求 URL——见 src/proxy.ts 注释）。
 *
 * @param props - 布局属性
 * @param props.children - 页面子内容
 * @param props.params - 路由参数（含 locale 段）
 */

export default async function DashboardLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;

  // 体验审查（2026-08）：会话 SSR 种子——复用守卫的 getCachedSession 结果，
  // 写入 QueryClient 脱水，客户端 NavUser 首帧零 get-session 请求。
  // A-80：getQueryClient 经 React.cache 返回**请求级单例**，与 page 层共享
  const queryClient = getQueryClient();
  const { session, caller } = await guardLayoutSession(queryClient, safeLocale);

  // 顶部公告条：web 渠道 + 当前会话角色（服务端过滤，US-13）；
  // 公告菜单角色取会话快照 additionalFields（展示向），鉴权角色用 caller
  const roles = [getUserRole(session?.user)].filter((r): r is string => Boolean(r));
  // 公告条为增强功能：取数失败不应阻断 dashboard 主流程（OCR medium）
  let announcement: Awaited<ReturnType<typeof getBarAnnouncement>> = null;
  try {
    // oxlint-disable-next-line react/purity -- 服务端组件：按请求时间过滤可见公告
    announcement = await getBarAnnouncement("web", roles, new Date());
  } catch {
    // 公告条降级为空
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <SidebarLayout
        layoutType="dashboard"
        isAdmin={caller.role === "admin"}
        announcement={announcement}
      >
        {/* 客户端鉴权边界（第二层防线）：服务端守卫只覆盖整页/RSC 请求，
            会话中途死亡（登出/过期/他处登出/封禁）后的软导航由此踢出 */}
        <ProtectedBoundary>
          {/* Phase 3：官方 admin 代登录提示条 + 停止按钮（仅 impersonatedBy 会话渲染） */}
          <StopImpersonating />
          {children}
        </ProtectedBoundary>
      </SidebarLayout>
    </HydrationBoundary>
  );
}
