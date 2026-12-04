import { cache } from "react";

/**
 * TanStack Query 客户端工厂（SSR 安全）。
 *
 * - Server：**每请求一个** QueryClient（`React.cache` 请求作用域）——同一请求
 *   内 layout/page/`AuthDataProvider` 服务端渲染获得**同一实例**（A-80/F-15：
 *   官方要求 per-request 单实例跨 loader/hydration/provider 复用；跨布局预取
 *   可见、HydrationBoundary 数据完整），跨请求不共享（缓存不串用户）
 * - Browser：单例，跨导航保持 React Query 缓存一致（AuthDataProvider 与
 *   @better-auth-ui/react hooks 共享同一缓存；登出经 useSignOut/
 *   ProtectedBoundary 清 ["auth", ...]）
 *
 * 供 @better-auth-ui/react 数据层与页面查询使用（AuthDataProvider 装配）。
 */
import { QueryClient } from "@tanstack/react-query";

/** 构建 QueryClient（SSR 场景默认 staleTime > 0，避免客户端立即重复请求）。 */
function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // 体验审查（2026-08）：用户资料/会话数据极少变化——30s 过短导致每次
        // 导航（间隔 >30s）都触发 get-session 重取，跨洋 DB 下放大延迟并造成
        // 用户按钮区域闪烁。提升到会话级窗口（30min）；登出/登入/资料变更由
        // 官方 mutation（useSignOut/useUpdateUser 等）与 ProtectedBoundary
        // focus/visibilitychange 事件驱动 invalidate 即时刷新（A-43）；
        // 权限强制在服务端 guards（resolveCaller 实时复核），客户端陈旧仅影响展示层
        staleTime: 30 * 60_000,
      },
    },
  });
}

/**
 * 请求级 QueryClient（A-80）：`React.cache` 保证同一 server request 内多次
 * 调用返回同一实例、跨请求隔离。请求作用域外（如 CLI/测试）React 退化为
 * 进程级 memo——仅影响非渲染路径，不构成用户间泄漏。
 */
const getCachedRequestQueryClient = cache(() => makeQueryClient());

let browserQueryClient: QueryClient | undefined;

/** QueryClient 实例类型（服务端/浏览器统一引用） */
export type QueryClientInstance = QueryClient;

/**
 * 获取当前环境的 QueryClient。
 *
 * @returns QueryClient 实例（server 每请求一个（React.cache 去重）；browser 进程内单例）
 */
export function getQueryClient(): QueryClient {
  if (typeof window === "undefined") {
    // Server：请求级单例（同请求 layout/page 复用，A-80）
    return getCachedRequestQueryClient();
  }
  browserQueryClient ??= makeQueryClient();
  return browserQueryClient;
}
