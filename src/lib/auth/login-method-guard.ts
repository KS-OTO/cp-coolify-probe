/**
 * 登录方式守卫：管理端 `auth.login_methods` 关闭的通道一律拒绝。
 *
 * @remarks 从 `role-login-guard.ts` 拆出（qlty 文件复杂度门禁）；端点归属表
 * 为线性声明，解析失败一律 fail-closed。
 */
import { APIError } from "better-auth";

import {
  LOGIN_METHODS_SETTING_KEY,
  parseLoginMethods,
  type LoginMethod,
} from "@/lib/auth/login-methods";

/** 登录方式端点归属 */
const LOGIN_METHOD_ENDPOINTS: Readonly<Record<string, LoginMethod>> = {
  "/sign-in/email": "password",
  "/sign-in/username": "password",
  "/sign-in/magic-link": "magic_link",
  "/magic-link/verify": "magic_link",
  "/sign-in/email-otp": "email_otp",
};

/**
 * 解析端点对应的登录方式。
 *
 * @param ctx - hooks.before 上下文（path + body）
 * @returns 登录方式；非登录端点返回 null
 */
function resolveLoginMethod(ctx: { path?: string; body?: unknown }): LoginMethod | null {
  const path = ctx.path;
  if (!path) return null;
  const method = LOGIN_METHOD_ENDPOINTS[path];
  if (method) return method;
  if (path !== "/email-otp/send-verification-otp") return null;
  // 同一端点还承载邮箱验证/重置；只拦登录用途（type=sign-in）
  const type = (ctx.body as { type?: unknown } | null | undefined)?.type;
  return type === "sign-in" ? "email_otp" : null;
}

/**
 * 登录方式守卫：管理端关闭某登录方式后，拒绝其端点（含已渲染旧页面的直调）。
 *
 * @param ctx - hooks.before 上下文（path + body）
 */
export async function assertLoginMethodAllowed(ctx: {
  path?: string;
  body?: unknown;
}): Promise<void> {
  const method = resolveLoginMethod(ctx);
  if (!method) return;
  const { getSetting } = await import("@/data/system-settings");
  const enabled = parseLoginMethods(await getSetting(LOGIN_METHODS_SETTING_KEY));
  if (enabled.includes(method)) return;
  throw new APIError("FORBIDDEN", {
    code: "LOGIN_METHOD_DISABLED",
    message: "该登录方式已停用",
  });
}
