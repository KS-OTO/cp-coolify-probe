import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getIntlayer } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { Auth as AuthView } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";
import { getSetting } from "@/data/system-settings";
import { auth } from "@/lib/auth";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/**
 * P03 注册页（signup-02 Block + better-auth-ui Auth view="signUp"）。
 *
 * 已登录用户访问 → 重定向 dashboard。
 * 注册成功 → 302 跳转 P11 注册结果页（契约 v2.1.1 裁定：不自动登录，引导邮箱验证）。
 *
 * v2.2.5（C18/C19/C20）：注册开关与注册方式——
 * - allow_registration=false → 渲染提示卡片（不渲染表单；服务端 hooks 同拒）
 * - registration_identifier → 表单上方标识说明（email/username/phone）
 *
 * @returns 注册页 JSX
 */
// 构建期健壮性（2026-08）：同 sign-in——社交按钮依赖运行时 oauth_providers 数据
export const dynamic = "force-dynamic";

export default async function SignUpPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: Promise<{ oauth_query?: string }>;
} = {}) {
  const [locale, params, session] = await Promise.all([
    getLocale(),
    searchParams,
    headers().then((headerValues) => auth.api.getSession({ headers: headerValues })),
  ]);
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("auth-sign-up");

  // OAuth Provider 的 prompt=create 会把已登录用户带回注册页续流，不可直接跳 dashboard
  if (session?.user && !params.oauth_query) {
    redirect(`/${safeLocale}/dashboard`);
  }

  // v2.2.5：注册开关与方式（服务端权威；页面呈现按配置）
  const [allowRegistrationRaw, identifierRaw] = await Promise.all([
    getSetting("allow_registration"),
    getSetting("registration_identifier"),
  ]);
  const allowRegistration = allowRegistrationRaw !== "false";
  const identifier = identifierRaw === "username" ? "username" : "email";
  // OCR-M1：标识提示文案（避免嵌套三元）
  const identifierHint = identifier === "username" ? content.registrationIdentifierUsername : null;

  return (
    <AuthLayout>
      {allowRegistration ? (
        <>
          {identifier !== "email" ? (
            <p className="mb-3 text-center text-sm text-muted-foreground">{identifierHint}</p>
          ) : null}
          <AuthView view="signUp" />
        </>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-lg border bg-muted/40 p-6 text-center">
          <p className="text-sm font-medium">{content.registrationDisabled}</p>
          <p className="text-xs text-muted-foreground">{content.registrationDisabledHint}</p>
        </div>
      )}
    </AuthLayout>
  );
}

/**
 * 注册页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-sign-up");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
