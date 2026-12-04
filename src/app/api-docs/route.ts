/**
 * /api-docs 入口（W11：307 重定向至 OpenAPI Reference 插件文档）。
 *
 * 用户故事：作为 API 调用开发者，我希望访问既有 /api-docs 地址直达文档，
 * 以便联调习惯不变（US-API-01）。
 *
 * @remarks
 * - 文档 UI 实体已迁移至 OpenAPIReferenceHandlerPlugin（route.ts 挂载，
 *   服务 /api/rpc/docs 与 /api/rpc/docs/spec.json）——消灭手写 HTML 与
 *   CDN/SRI 维护负担（F-12），spec 由 generator 运行时同源产出
 * - 本路由保留 issue #9 守卫三态（匿名浏览器 307 登录 / 程序化 401 /
 *   非管理员 403），管理员则 307 到插件文档路径（守卫再由 plugin allow 复核）
 * - 文档路由不参与 i18n；spec 内容语言遵循 W17（中文，预留扩展）
 * - 该路由 **仅 GET 方法有效**，无副作用
 */
import { NextResponse } from "next/server";

import { resolveApiDocsAccess } from "@/lib/api-docs/access";

/** 插件文档路径（docsPath 挂于 /api/rpc 前缀下） */
const DOCS_LOCATION = "/api/rpc/docs";

/**
 * GET /api-docs：守卫通过后 307 至插件文档。
 *
 * @param request - 入站请求（守卫读取 headers 判定会话与响应语义）
 * @returns 307 重定向或守卫阻断响应
 */
export async function GET(request: Request): Promise<Response> {
  const denied = await resolveApiDocsAccess(request);
  if (denied) return denied;

  return new NextResponse(null, {
    status: 307,
    headers: { location: DOCS_LOCATION, "cache-control": "no-store" },
  });
}
