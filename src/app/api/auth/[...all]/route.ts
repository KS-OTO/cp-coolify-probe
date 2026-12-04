import type { NextRequest } from "next/server";

import { toNextJsHandler } from "better-auth/next-js";

import { getAuth } from "@/lib/auth";
import { withNoStore } from "@/lib/http/json-response";

/**
 * better-auth API 路由处理器。
 *
 * 处理所有 /api/auth/** 请求（登录/注册/登出/Session管理等）。
 * `toNextJsHandler` 是 better-auth 官方 Next.js 集成入口。
 *
 * @remarks
 * - 所有 better-auth 端点由此处理：sign-in、sign-up、sign-out、session、callback 等
 * - CORS / CSP 配置在 next.config.ts 中统一处理
 * - **显式 no-store**：EdgeOne 会按默认规则缓存缺少缓存头的 GET（曾缓存
 *   `/api/auth/organization/list` 24h → 跨用户陈旧数据），源站必须声明不可缓存
 */
/** 每次请求解析当前实例（管理端修改 captcha 等配置后会重建，不能固化 handler） */
async function handlers(): Promise<ReturnType<typeof toNextJsHandler>> {
  return toNextJsHandler(await getAuth());
}

/** GET（含会话/组织/API Key 等读端点） */
export async function GET(request: NextRequest): Promise<Response> {
  const { GET: handle } = await handlers();
  return withNoStore(await handle(request));
}

/** POST（登录/注册/写端点） */
export async function POST(request: NextRequest): Promise<Response> {
  const { POST: handle } = await handlers();
  return withNoStore(await handle(request));
}
