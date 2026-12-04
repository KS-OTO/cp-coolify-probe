/**
 * 请求级会话缓存（React.cache）。
 *
 * 同一请求内（布局守卫 / Server Action 鉴权 / 审计记录 / 页面组件）多次调用
 * `auth.api.getSession` 时只执行一次真实查询，消除 sessions/users 重复查询
 * （v2.1.1 dev 审计 ARCH-1/ARCH-2）。
 *
 * @remarks
 * - `React.cache()` 是 React **请求作用域**缓存：同一请求内第二次调用命中缓存，
 *   跨请求不共享——本模块是会话读路径唯一允许的 memo 形态，**封顶为请求级**
 *   （A-24 / 裁决 §9.1-3：会话吊销立即生效，禁止任何跨请求会话缓存；
 *   服务端 `session.cookieCache` 关闭由 W1 在 config.ts 落地，吊销读路径
 *   的实时性另由 guards.resolveCaller 系列 DB 复核保证）
 * - 必须传入 `await headers()` 后调用（better-auth cookie 解析依赖请求头）
 */
import "server-only";
import { headers } from "next/headers";
import { cache } from "react";

import { auth } from "@/lib/auth";

/**
 * 获取当前会话（同请求内缓存去重）。
 *
 * @returns 会话对象或 null
 */
export const getCachedSession = cache(async () => {
  return auth.api.getSession({ headers: await headers() });
});
