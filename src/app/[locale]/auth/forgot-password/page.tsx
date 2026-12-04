import type { Metadata } from "next";

import { getIntlayer } from "intlayer";

import { Auth as AuthView } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";

/**
 * P04 忘记密码页（better-auth-ui Auth view="forgotPassword"）。
 *
 * @returns 忘记密码页 JSX
 */
export default function ForgotPasswordPage() {
  return (
    <AuthLayout>
      <AuthView view="forgotPassword" />
    </AuthLayout>
  );
}

/**
 * 忘记密码页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-forgot-password");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
