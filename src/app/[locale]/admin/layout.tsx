import { forbidden } from "next/navigation";
import type { ReactNode } from "react";

import { dehydrate, HydrationBoundary } from "@tanstack/react-query";

import { StopImpersonating } from "@/components/auth/admin/stop-impersonating";
import { ProtectedBoundary } from "@/components/layout/protected-boundary";
import SidebarLayout from "@/components/layout/SidebarLayout";
import { guardLayoutSession } from "@/lib/auth/layout-session";
import { listGrantedPermissions } from "@/lib/auth/permissions";
import { getQueryClient } from "@/lib/auth/query-client";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * Admin 后台布局（L04）— 鉴权守卫 + 角色守卫。
 *
 * - 未登录 / 被禁用（banned）/ 用户已删除 → 重定向登录页
 *   （红线 10 + 裁决 §9.1-3：banned/role 经 guards.resolveCallerFromSession
 *   以 **DB 实时值** 裁决，快照窗口零残留；角色禁用同样拦截）
 * - 非管理员（实时 role ≠ admin）→ 抛 forbidden() 中断（P12 forbidden.tsx，
 *   对齐规划 §六）
 *
 * 重定向按当前页面语言加前缀（`/zh-CN/auth/sign-in`），避免未加前缀链接
 * 被 intlayerProxy 按 cookie 语言重定向导致的语言跳变。深链回跳 `redirectTo`
 * 由 proxy 的 pending-cookie 注入（A-76——Next 16 RSC 布局无法获知当前
 * pathname，见 src/proxy.ts 注释）。
 *
 * @param props - 布局属性
 * @param props.children - 页面子内容
 * @param props.params - 路由参数（含 locale 段）
 */

export default async function AdminLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;

  // 体验审查（2026-08）：会话 SSR 种子（同 dashboard 布局，NavUser 首帧零请求）。
  // A-80：getQueryClient 经 React.cache 返回**请求级单例**，与 page 层共享
  const queryClient = getQueryClient();
  const { caller } = await guardLayoutSession(queryClient, safeLocale);
  const permissions = await listGrantedPermissions(caller.role ?? "");
  // cp#181：允许持有 users.view 的 scoped 角色进入管理面（页面/接口各自再校验权限点）；
  // 无 users.view 的普通用户仍 403。
  if (caller.role !== "admin" && !permissions.includes("users.view")) {
    // 前端审查 P1：redirect 到 /forbidden 无路由（普通用户实际看到 404）——
    // 改抛 forbidden() 中断（需 next.config experimental.authInterrupts），
    // Next 渲染 [locale]/forbidden.tsx（HTTP 403 + 本地化文案）
    forbidden();
  }

  // P2-10：菜单按可访问权限点过滤（admin 短路返回全量，既有菜单项零隐藏）。
  // 只向客户端传字符串数组，避免 server-only 依赖进入 client bundle。
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <SidebarLayout layoutType="admin" isAdmin permissions={permissions}>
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
