import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { resolveCallerFromSession } from "@/lib/auth/guards";
import type { getQueryClient } from "@/lib/auth/query-client";
import { resolveMustChangePasswordGate } from "@/lib/auth/role-guard";
import { seedSessionQuery } from "@/lib/auth/session-hydration";
import { isTwoFactorRequired, resolveTwoFactorEnrollmentGate } from "@/lib/auth/two-factor-policy";

type QueryClient = ReturnType<typeof getQueryClient>;

/** 强制 2FA：未绑定用户只能去安全设置完成 TOTP 绑定。 */
async function redirectIfTwoFactorRequired(
  caller: Awaited<ReturnType<typeof resolveCallerFromSession>>,
  pathname: string,
): Promise<void> {
  const gate = resolveTwoFactorEnrollmentGate({
    signedIn: true,
    required: await isTwoFactorRequired(),
    enabled: caller?.twoFactorEnabled === true,
    pathname,
  });
  if (gate.action === "redirect") redirect(gate.to);
}

/**
 * 后台布局公共守卫：会话 SSR 种子 + 登录/禁用校验 + 强制改密/2FA。
 *
 * @param queryClient - 请求级 QueryClient
 * @param locale - 当前语言（重定向前缀）
 * @returns 会话与调用者（已通过基础守卫）
 */
export async function guardLayoutSession(queryClient: QueryClient, locale: string) {
  const session = await seedSessionQuery(queryClient);
  const caller = await resolveCallerFromSession(session);
  if (!caller || caller.banned || !caller.roleEnabled) {
    redirect(`/${locale}/auth/sign-in`);
  }
  const requestPathname = (await headers()).get("x-request-pathname");
  if (requestPathname !== null) {
    const gate = resolveMustChangePasswordGate({
      signedIn: true,
      mustChangePassword: caller.mustChangePassword,
      pathname: requestPathname,
    });
    if (gate.action === "redirect") redirect(gate.to);
    await redirectIfTwoFactorRequired(caller, requestPathname);
  }
  return { session, caller, requestPathname };
}
