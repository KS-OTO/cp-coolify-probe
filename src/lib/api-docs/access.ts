/**
 * API 文档访问守卫（issue #9）。
 *
 * `/api-docs`（Scalar UI）与 `/openapi.json`（契约生成物）共用同一访问边界：
 * 仅管理员会话放行。判定复用 better-auth 会话与既有角色体系，不新建认证机制。
 *
 * - 匿名 + 浏览器语义（Accept 含 text/html）：307 → 登录页（相对路径，
 *   规避反代链路上 x-forwarded-host/协议差异导致的绝对 URL 回环）；
 *   登录成功后可回访。
 * - 匿名 + 程序化语义：401 JSON——避免把 API 探测变成重定向循环，语义明确。
 * - 已认证非管理员：403（权限边界语义，与 oRPC FORBIDDEN 对齐）。
 * - 全部响应 no-store：契约内容不得落入共享缓存。
 *
 * @param request 入站请求（读取 headers 判定会话与响应语义）
 * @returns 放行返回 `null`；否则返回应直接下发的阻断响应
 */
import "server-only";
import { NextResponse } from "next/server";

import { resolveCaller } from "@/lib/auth/guards";

/** 登录页路径（固定默认 locale：文档路由不参与 i18n，面向开发者固定英文 UI） */
const SIGN_IN_PATH = "/zh-CN/auth/sign-in";

export async function resolveApiDocsAccess(request: Request): Promise<Response | null> {
  // A-24 / D14：角色、banned、roleEnabled 取 DB 实时值，而非会话快照。
  const caller = await resolveCaller(request.headers);

  if (caller) {
    if (caller.role === "admin" && !caller.banned && caller.roleEnabled) {
      return null;
    }
    return NextResponse.json(
      { message: "Forbidden" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }

  const accept = request.headers.get("accept") ?? "";
  if (accept.includes("text/html")) {
    return new NextResponse(null, {
      status: 307,
      headers: { location: SIGN_IN_PATH, "cache-control": "no-store" },
    });
  }
  return NextResponse.json(
    { message: "Unauthorized" },
    { status: 401, headers: { "cache-control": "no-store" } },
  );
}
