import type { Metadata } from "next";

import { getIntlayer, getLocalizedUrl } from "intlayer";
import { getLocale } from "next-intlayer/server";

import { VerifyEmail } from "@/components/auth/verify-email";
import AuthLayout from "@/components/layout/AuthLayout";
import { DEFAULT_LOCALE, isValidLocale, type AppLocale } from "@/lib/i18n/locales";

/**
 * P11 注册结果页（注册成功 → 引导查收验证邮件）。
 *
 * 契约 v2.1.1 裁定：注册成功不自动登录。服务端要求邮箱验证时，官方 `SignUp`
 * 在**邮件确已投递**（`capabilities.emailDeliveryReady`）后落本页
 * （`signUpVerificationSegment`，A-01）；投递能力未就绪时落官方 `verify-email`
 * 视图，由卡片显示诚实的「通道不可用」说明——两种落点都不会跳 `/dashboard`
 * 造成「注册失败」的错觉（A-01 原缺陷），也不会宣称未发送的邮件已送达（A-41）。
 *
 * 页面复用官方 `VerifyEmail` 卡片：显示目标邮箱、60s 冷却重发、
 * 无邮箱时自助补录（A-38）、以及「已经验证过邮箱？去登录」出口。
 *
 * @returns 注册结果页 JSX
 */
export default async function RegisterResultPage() {
  const locale = await getLocale();
  const safeLocale: AppLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  const content = getIntlayer("auth-register-result");

  return (
    <AuthLayout>
      <div className="flex w-full max-w-sm flex-col gap-4">
        <div className="space-y-1 text-center">
          <h1 className="text-xl font-semibold text-foreground">{content.title}</h1>
          <p className="text-sm text-muted-foreground">{content.subtitle}</p>
        </div>
        <VerifyEmail />
        {/* A-01 落点兜底出口：验证完成后仍需回登录页换会话（未自动登录时） */}
        <p className="text-center text-xs text-muted-foreground">
          <a
            className="underline underline-offset-4"
            href={getLocalizedUrl("/auth/sign-in", safeLocale)}
          >
            {content.signInNow}
          </a>
        </p>
      </div>
    </AuthLayout>
  );
}

/**
 * 注册结果页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-register-result");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
