/**
 * 强制两步验证策略（`security.2fa_required`）。
 *
 * 读取 system_settings 并缓存 10s；管理端写入后主动失效。策略开启时，
 * 未绑定 2FA 的会话只能访问个人资料/设置相关端点，其余 oRPC 请求被拒绝；
 * 页面层由 dashboard/admin 布局重定向到安全设置页完成绑定。
 */
import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { users } from "@/db/schema/users";
import { isStaticAssetPath, splitLocalePrefix } from "@/lib/auth/locale-path";
import { asRecord } from "@/lib/json";

/** 策略缓存 TTL（ms） */
const POLICY_TTL_MS = 3_000;

/** 全局缓存槽（跨 dev realm 复用） */
const cacheSlot = asRecord<{
  __twoFactorRequired?: { value: boolean; expiresAt: number };
}>(globalThis);

/** 读取策略（DB 失败保守=false，绝不阻断登录主流程）。 */
export async function isTwoFactorRequired(): Promise<boolean> {
  const now = Date.now();
  const cached = cacheSlot.__twoFactorRequired;
  if (cached && cached.expiresAt > now) return cached.value;
  let required = false;
  try {
    const { getSetting } = await import("@/data/system-settings");
    required = (await getSetting("security.2fa_required")) === "true";
  } catch {
    required = false;
  }
  cacheSlot.__twoFactorRequired = { value: required, expiresAt: now + POLICY_TTL_MS };
  return required;
}

/** 管理端写入后清空策略缓存（立即生效）。 */
export function clearTwoFactorPolicyCache(): void {
  delete cacheSlot.__twoFactorRequired;
}

/** 读取目标用户是否已绑定 2FA（失败保守=false → 强制绑定）。 */
export async function isUserTwoFactorEnabled(userId: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ enabled: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return row?.enabled === true;
  } catch {
    return false;
  }
}

/** oRPC 侧允许在未绑定 2FA 时继续访问的路径前缀（设置/资料读取）。 */
const ENROLLMENT_ALLOWED_PREFIXES: readonly string[] = ["/profile"];

/** 判断 oRPC 路径是否豁免强制 2FA。 */
export function isTwoFactorEnrollmentAllowedPath(path: string): boolean {
  const pathOnly = path.split(/[?#]/)[0] ?? "";
  return ENROLLMENT_ALLOWED_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
}

/** 页面侧豁免路径（安全设置 + 登出）。 */
const PAGE_ALLOWED_PREFIXES: readonly string[] = ["/dashboard/settings/security", "/auth/sign-out"];

/** 页面强制 2FA 判定入参。 */
export interface TwoFactorEnrollmentGateParams {
  signedIn: boolean;
  required: boolean;
  enabled: boolean;
  /** 含 locale 前缀的 pathname */
  pathname: string;
}

/** 页面强制 2FA 判定结局。 */
export type TwoFactorEnrollmentGateDecision =
  | { action: "allow" }
  | { action: "redirect"; to: string };

/**
 * 强制 2FA 页面判定。
 *
 * - 未登录 / 策略关闭 / 已绑定 → allow
 * - 静态资产、安全设置页、登出 → allow（避免重定向环）
 * - 其余 → redirect 到 locale 化的安全设置页并带 `two_factor=required`
 */
export function resolveTwoFactorEnrollmentGate(
  params: TwoFactorEnrollmentGateParams,
): TwoFactorEnrollmentGateDecision {
  if (!params.signedIn || !params.required || params.enabled) return { action: "allow" };
  const pathOnly = params.pathname.split(/[?#]/)[0] ?? "";
  const { localePrefix, rest } = splitLocalePrefix(pathOnly);
  if (isStaticAssetPath(rest)) return { action: "allow" };
  for (const prefix of PAGE_ALLOWED_PREFIXES) {
    if (rest === prefix || rest.startsWith(`${prefix}/`)) return { action: "allow" };
  }
  return {
    action: "redirect",
    to: `${localePrefix}/dashboard/settings/security?two_factor=required`,
  };
}
