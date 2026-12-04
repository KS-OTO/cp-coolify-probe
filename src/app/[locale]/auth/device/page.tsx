import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getIntlayer } from "intlayer";

import { DeviceApproval } from "@/components/auth/device/device-approval";
import AuthLayout from "@/components/layout/AuthLayout";
import { auth } from "@/lib/auth";
import { getUserBanned } from "@/lib/auth/session-user";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";
import { appendRedirectParam } from "@/lib/net/redirect";

/**
 * 设备授权审批页（P-DEVICE，官方 deviceAuthorization 插件站内落点）。
 *
 * 设备端展示的 `verification_uri` 指向 `/[locale]/auth/device`，
 * `verification_uri_complete` 追加 `?user_code=`；本页：
 * - 要求登录（未登录/被封禁 → 登录页并保留含 `user_code` 的深链回跳）；
 * - 将短码交给客户端审批视图（`DeviceApproval`）完成认领 + approve/deny。
 *
 * `force-dynamic`：会话与 `?user_code=` 均为请求期数据，禁止静态固化。
 *
 * @param props - 路由参数
 * @param props.params - locale 段
 * @param props.searchParams - 设备端附带的 `user_code`
 * @returns 审批页 JSX
 */
export const dynamic = "force-dynamic";

export default async function DeviceAuthorizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [routeParams, query, session] = await Promise.all([
    params,
    searchParams,
    headers().then((headerValues) => auth.api.getSession({ headers: headerValues })),
  ]);
  const safeLocale = isValidLocale(routeParams.locale) ? routeParams.locale : DEFAULT_LOCALE;
  const rawCode = Array.isArray(query.user_code) ? query.user_code[0] : query.user_code;
  const userCode = typeof rawCode === "string" ? rawCode.trim() : "";
  const selfPath = `/${safeLocale}/auth/device${
    userCode ? `?user_code=${encodeURIComponent(userCode)}` : ""
  }`;

  // 未登录或封禁残留会话一律回登录页；深链保留 user_code，登录后可直接审批
  if (!session?.user || getUserBanned(session.user)) {
    redirect(appendRedirectParam(`/${safeLocale}/auth/sign-in`, selfPath));
  }

  return (
    <AuthLayout>
      <DeviceApproval initialUserCode={userCode} />
    </AuthLayout>
  );
}

/**
 * 审批页元数据（auth-device 字典，三语）。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-device");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
