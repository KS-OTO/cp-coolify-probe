import type { Metadata } from "next";

import { getIntlayer } from "intlayer";

import { Auth as AuthView } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";

/**
 * P05 重置密码页（better-auth-ui Auth view="resetPassword"，token 路由参数）。
 *
 * @returns 重置密码页 JSX
 */
export default function ResetPasswordPage() {
  return (
    <AuthLayout>
      <AuthView view="resetPassword" />
    </AuthLayout>
  );
}

/**
 * 重置密码页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-reset-password");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
