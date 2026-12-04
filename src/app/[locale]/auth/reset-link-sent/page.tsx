import type { Metadata } from "next";

import { getIntlayer } from "intlayer";

import { Auth as AuthView } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";

/**
 * P06 重置链接已发送页（better-auth-ui Auth view="resetLinkSent"）。
 *
 * @returns 重置链接已发送页 JSX
 */
export default function ResetLinkSentPage() {
  return (
    <AuthLayout>
      <AuthView view="resetLinkSent" />
    </AuthLayout>
  );
}

/**
 * 重置链接已发送页元数据。
 *
 * @returns Metadata
 */
export function generateMetadata(): Metadata {
  const content = getIntlayer("auth-reset-link-sent");
  return {
    title: content.title,
    description: content.subtitle,
  };
}
