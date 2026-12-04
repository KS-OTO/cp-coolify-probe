import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { viewPaths } from "@better-auth-ui/core";
import { getIntlayer } from "intlayer";

import { Auth } from "@/components/auth/auth";
import { resolveUiAuthCapabilities } from "@/components/auth/auth-capabilities";
import AuthLayout from "@/components/layout/AuthLayout";
import { getAuthCapabilities } from "@/lib/auth/config";
import { emailOtpPlugin } from "@/lib/auth/email-otp-plugin";
import { magicLinkPlugin } from "@/lib/auth/magic-link-plugin";
import { oauthProviderPlugin } from "@/lib/auth/oauth-provider-plugin";
import { phoneNumberPlugin } from "@/lib/auth/phone-number-plugin";
import { twoFactorPlugin } from "@/lib/auth/two-factor-plugin";
import { DEFAULT_LOCALE, isValidLocale, type AppLocale } from "@/lib/i18n/locales";
import { asRecord } from "@/lib/json";

/**
 * 认证视图动态路由（官方 Next.js 集成「Create the Auth Page」契约）。
 *
 * 白名单来源（A-40/F-02：此前只汇总 magic-link/two-factor，导致官方内置的
 * `callback` / `error` / `redirect` 视图无路由可访问 → 404）：
 * 1. 官方内置 `viewPaths.auth`（sign-in/sign-up/forgot-password/reset-password/
 *    reset-link-sent/verify-email/sign-out/callback/error/redirect）；
 * 2. 已启用插件的 `viewPaths.auth`（two-factor 挑战页；magic-link 仅在服务端
 *    邮件能力可用时——A-41，否则该端点未注册，路由可达即假能力）。
 *
 * 静态路由（`auth/sign-in/page.tsx` 等）优先级高于本动态路由，因此内置段
 * 同时存在于两处不会造成双重维护：命中静态页时本路由不参与。
 * 非法段一律 `notFound()`。
 */

/**
 * 汇总本路由允许的视图段。
 *
 * @param magicLinkEnabled - 服务端是否注册了 magic-link 端点（能力驱动，A-41）
 * @param emailOtpEnabled - 服务端是否注册了 email-otp 端点（outbox 装配 + 可投递）
 * @returns 允许的段集合
 */
function buildAllowedPaths(magicLinkEnabled: boolean, emailOtpEnabled: boolean): Set<string> {
  const pluginViews = [
    twoFactorPlugin().viewPaths?.auth ?? {},
    ...(magicLinkEnabled ? [magicLinkPlugin().viewPaths?.auth ?? {}] : []),
    // A-41 同口径：服务端未注册 emailOTP 时该段必须 404，而不是渲染
    // 「点了收不到验证码」的死通道视图
    ...(emailOtpEnabled ? [emailOtpPlugin().viewPaths?.auth ?? {}] : []),
    // 手机号登录/找回密码视图：服务端 phoneNumber 插件恒注册（短信通道可替换）
    phoneNumberPlugin().viewPaths?.auth ?? {},
    // OAuth Provider：同意页 / OAuth 感知注册页 / 账号选择页
    oauthProviderPlugin().viewPaths?.auth ?? {},
  ];

  return new Set<string>(
    [
      ...Object.values(asRecord(viewPaths.auth)),
      ...pluginViews.flatMap((source) => Object.values(asRecord(source))),
    ].filter((value): value is string => typeof value === "string" && value.length > 0),
  );
}

/**
 * 渲染认证视图。
 *
 * @param props - 路由参数
 * @param props.params - locale 与视图段
 * @returns 认证布局内的官方 `<Auth>` 视图（非法段 404）
 */
export default async function AuthViewPage({
  params,
}: {
  params: Promise<{ locale: string; path: string }>;
}) {
  // 能力面唯一来源：服务端 getAuthCapabilities()（客户端不读 env——A-41）
  const [{ path }, capabilities] = await Promise.all([params, getAuthCapabilities()]);
  const uiCapabilities = resolveUiAuthCapabilities(capabilities);

  if (
    !buildAllowedPaths(uiCapabilities.magicLinkEnabled, uiCapabilities.emailOtpEnabled).has(path)
  ) {
    notFound();
  }

  return (
    <AuthLayout>
      <Auth path={path} />
    </AuthLayout>
  );
}

/** 视图段 → auth-flows 字典的 metadata 分组前缀（A-60：不得硬编码英文） */
const METADATA_GROUP_BY_PATH: Record<string, string> = {
  callback: "callback",
  error: "error",
  redirect: "redirect",
  "magic-link": "magicLink",
  "magic-link-sent": "magicLinkSent",
  "email-otp": "emailOtp",
  "phone-number": "phoneNumber",
  "phone-number-forgot-password": "phoneNumber",
  "phone-number-reset-password": "phoneNumber",
  "two-factor": "twoFactor",
  "verify-email": "verifyEmail",
  "oauth-consent": "oauthConsent",
  "oauth-sign-up": "oauthSignUp",
  "select-account": "oauthSelectAccount",
};

/**
 * 认证视图元数据（按 locale 取 `auth-flows` 字典，A-60）。
 *
 * @param props - 路由参数
 * @param props.params - locale 与视图段
 * @returns Metadata
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; path: string }>;
}): Promise<Metadata> {
  const { locale, path } = await params;
  const safeLocale: AppLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const copy = getIntlayer("auth-flows", safeLocale) as Record<string, string>;
  const group = METADATA_GROUP_BY_PATH[path] ?? "fallback";

  return {
    title: copy[`metadata.${group}.title`] ?? copy["metadata.fallback.title"],
    description: copy[`metadata.${group}.description`] ?? copy["metadata.fallback.description"],
  };
}
