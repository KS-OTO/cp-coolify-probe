import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getIntlayer } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { SignOut } from "@/components/auth/sign-out";
import AuthLayout from "@/components/layout/AuthLayout";
import { auth } from "@/lib/auth";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";
import { displayText } from "@/lib/text";

/**
 * P07 登出页（官方 UserButton 登出落点）。
 *
 * 挂载即触发登出（官方 SignOut 组件），完成后跳转登录页；
 * 未登录访问直接重定向登录页。
 *
 * @returns 登出页 JSX
 */
export default async function SignOutPage() {
  const locale = await getLocale();
  const safeLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    redirect(`/${safeLocale}/auth/sign-in`);
  }

  return (
    <AuthLayout>
      <SignOut />
    </AuthLayout>
  );
}

/**
 * 登出页元数据（A-60：独立文案，不再复用登录页字典）。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const flows = getIntlayer("auth-flows");
  return {
    title: displayText(flows["metadata.signOut.title"]),
    description: displayText(flows["metadata.signOut.description"]),
  };
}
