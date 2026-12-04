import { resolveAuditRequestId } from "@/lib/audit-request-id";
/**
 * /sign-in 失败审计入参组装（从 audit-hooks 拆出，≤500 行门）。
 *
 * 判定：路径以 `/sign-in` 开头且返回值不是成功响应（无 token/url）→ 记录
 * 失败登录日志；成功响应留给 session.create.after 的成功审计，避免双写。
 */
import { asRecord } from "@/lib/json";
import { resolveClientIp } from "@/lib/net/client-ip";

/** 判断 /sign-in 端点返回值是否为成功响应（含 token/url） */
function isSignInSuccess(returned: unknown): boolean {
  if (!returned || typeof returned !== "object") return false;
  return "token" in returned || "url" in returned;
}

/** 从请求 body 提取邮箱（尽力而为，失败可空） */
function extractEmail(body: unknown): string | undefined {
  if (body && typeof body === "object" && "email" in body && typeof body.email === "string") {
    return body.email;
  }
  return undefined;
}

/** 从错误响应提取失败原因（截断 200 字符） */
function extractFailReason(returned: unknown): string | undefined {
  if (returned && typeof returned === "object" && "message" in returned) {
    return String(returned.message).slice(0, 200);
  }
  return undefined;
}

/** 登录日志轻量入参（与 insertLoginLog 兼容子集；exactOptional 对齐） */
export interface InsertLoginLogInputLite {
  email?: string | undefined;
  ip?: string | undefined;
  userAgent?: string | undefined;
  result: string;
  failReason?: string | undefined;
  requestId?: string | undefined;
}

/** 判定并组装 /sign-in 失败审计入参（非 sign-in 路径或成功响应 → null） */
// oxlint-disable-next-line complexity -- 请求体/响应/路径的顺序判定映射
export function signInFailureAuditInput(inputContext: unknown): InsertLoginLogInputLite | null {
  const ctx = asRecord(inputContext);
  const path = typeof ctx.path === "string" ? ctx.path : "";
  if (!path.startsWith("/sign-in")) return null;
  const returned = asRecord(ctx.context)?.returned;
  if (isSignInSuccess(returned)) return null;
  const headers = asRecord(ctx.request)?.headers;
  const headerBag = headers instanceof Headers ? headers : null;
  return {
    email: extractEmail(ctx.body),
    ip: (headerBag ? resolveClientIp(headerBag) : null) ?? undefined,
    userAgent: headerBag?.get("user-agent") ?? undefined,
    result: "error",
    failReason: extractFailReason(returned),
    requestId: resolveAuditRequestId(headerBag),
  };
}
