import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getIntlayer } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { Auth as AuthView } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { auth } from "@/lib/auth";
import { getUserBanned } from "@/lib/auth/session-user";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * P02 登录页（login-02 Block + better-auth-ui Auth view="signIn"）。
 *
 * 已登录用户访问 → 重定向 dashboard。
 *
 * OCR-M1：OAuth 判定拒绝经 onAPIError.errorURL 302 回本页并携带 ?error=；
 * 此处仅做模糊提示（真实错误码仅审计可见，客户端不展示判定细节）。
 *
 * @param props - 路由参数（searchParams 为 Promise，Next 16 约定）
 * @returns 登录页 JSX
 */
// 构建期健壮性（2026-08）：登录页社交按钮依赖 oauth_providers 数据——
// SSG 固化会导致跨洋 DB 抖动时按钮缺失；动态渲染保证运行时数据
export const dynamic = "force-dynamic";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; oauth_query?: string; sig?: string }>;
}) {
  const [locale, params, session] = await Promise.all([
    getLocale(),
    searchParams,
    headers().then((headerValues) => auth.api.getSession({ headers: headerValues })),
  ]);
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  // banned（会话存留）不重定向：否则本页 → dashboard → 布局守卫（banned →
  // 登录页）→ 本页形成 ERR_TOO_MANY_REDIRECTS 循环（issue #73 E2E 实测；
  // 正常封禁流程会同步销毁会话，此处兜底直改 DB / 异常残留会话的场景）
  // OAuth Provider 续流（prompt=login）会带签名 oauth_query 回到登录页；
  // 此时即使已有会话也不能跳 dashboard，否则丢失授权请求（客户端再次登录后由
  // oauthProviderClient 自动携带该 query 续流）。
  if (session?.user && !getUserBanned(session.user) && !params.oauth_query && !params.sig) {
    redirect(`/${safeLocale}/dashboard`);
  }

  const content = getIntlayer("auth-sign-in");

  return (
    <AuthLayout>
      {params.error ? (
        <Alert variant="destructive" role="alert" className="mb-4">
          <AlertTitle>{content.oauthErrorHint}</AlertTitle>
        </Alert>
      ) : null}
      <AuthView view="signIn" />
    </AuthLayout>
  );
}

/**
 * 登录页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-sign-in");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
