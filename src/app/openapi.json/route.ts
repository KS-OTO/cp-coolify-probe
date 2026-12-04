/**
 * OpenAPI 契约受保护输出端点（issue #9）。
 *
 * 替代原 `public/openapi.json` 静态暴露：生成物写至 `src/lib/openapi/generated/`
 * （不入库，随构建产出），本路由**运行时读取**并受认证守卫输出——文档页面
 * 与契约数据保持同一访问边界（仅管理员）。
 *
 * - URL 维持 `/openapi.json`：Scalar `data-url` 与既有联调习惯零改动
 * - 运行时读文件而非编译期 import：类型检查不再依赖生成物先于生成存在
 *   （CI typecheck 先于 openapi:generate 执行），新 clone 开箱可跑
 * - 生成物缺失 → 500 显性失败（属部署错误，不应静默降级）
 * - 响应 no-store：契约内容不落入共享缓存
 *
 * @param request 入站请求（守卫读取 headers 判定会话与响应语义）
 * @returns 契约 JSON
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { resolveApiDocsAccess } from "@/lib/api-docs/access";

export const dynamic = "force-dynamic";

const SPEC_PATH = join(process.cwd(), "src", "lib", "openapi", "generated", "openapi.json");
let specBody: Promise<string> | undefined;

async function readSpecBody(): Promise<string> {
  specBody ??= readFile(SPEC_PATH, "utf-8");
  try {
    return await specBody;
  } catch (error) {
    specBody = undefined;
    throw error;
  }
}

export async function GET(request: Request): Promise<Response> {
  const denied = await resolveApiDocsAccess(request);
  if (denied) return denied;

  const raw = await readSpecBody();
  return new Response(raw, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "referrer-policy": "no-referrer",
    },
  });
}
