/**
 * 外部文档域的 spec 端点：`GET /api/rpc/docs/sources/<slug>`。
 *
 * 文档站的 Scalar 切换器按 `sources[].url` 取 spec，CSP 是 `default-src 'self'`
 * 且外部站点 CORS 不可控 —— 因此**必须由本域同源提供**，不能让浏览器直接去对方站点拉。
 *
 * 访问边界与 `/api/rpc/docs` 完全一致（`resolveApiDocsAccess`：仅管理员会话放行，
 * issue #9 红线：契约不得公网泄露）。`no-store`：契约内容不得落共享缓存。
 */
import { NextResponse } from "next/server";

import { resolveApiDocsAccess } from "@/lib/api-docs/access";
import { loadExternalApiDocSources } from "@/lib/api-docs/external-sources";

/** 强制动态执行（鉴权 + 文件系统读取，不可预渲染） */
export const dynamic = "force-dynamic";

/**
 * 返回指定文档域的原始 spec。
 *
 * @param request - 入站请求（访问守卫读取会话）
 * @param context - 路由参数（Next 16：`params` 为 Promise）
 * @returns 200 spec JSON；未登记返回 404；未授权由守卫直接下发 401/403/307
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const denied = await resolveApiDocsAccess(request);
  if (denied) return denied;

  const { slug } = await context.params;
  const source = loadExternalApiDocSources().find((candidate) => candidate.slug === slug);
  if (!source) {
    return NextResponse.json(
      { message: "Not Found" },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }

  return new NextResponse(JSON.stringify(source.spec), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
