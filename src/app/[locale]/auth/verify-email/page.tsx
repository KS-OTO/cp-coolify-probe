import type { Metadata } from "next";

import { getIntlayer } from "intlayer";

import { Auth as AuthView } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";

/**
 * P07 邮箱验证结果页（better-auth-ui Auth view="verifyEmail"）。
 *
 * 成功/失败/过期三态由 Auth 组件自动判定。
 *
 * @returns 邮箱验证页 JSX
 */
export default function VerifyEmailPage() {
  return (
    <AuthLayout>
      <AuthView view="verifyEmail" />
    </AuthLayout>
  );
}

/**
 * 邮箱验证页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-verify-email");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
