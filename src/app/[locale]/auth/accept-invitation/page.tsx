import type { Metadata } from "next";

import { getIntlayer } from "intlayer";

import { Auth } from "@/components/auth/auth";
import AuthLayout from "@/components/layout/AuthLayout";
import { displayText } from "@/lib/text";

/**
 * 组织邀请接受页（better-auth organization 插件 + 官方 AcceptInvitation 视图）。
 *
 * 邀请邮件链接：`/{locale}/auth/accept-invitation?invitationId=...`
 * 视图由 `organizationPlugin` 注册到 `<Auth>` 的 `acceptInvitation` 视图
 * （默认路径段 "accept-invitation"，见 @better-auth-ui/core/plugins/organization）。
 *
 * @returns 认证布局内的邀请接受视图
 */
export default function AcceptInvitationPage() {
  return (
    <AuthLayout>
      <Auth path="accept-invitation" />
    </AuthLayout>
  );
}

/**
 * 邀请接受页元数据（A-60：按 locale 取 `auth-flows` 字典，不再硬编码英文）。
 *
 * @param props - 路由参数
 * @param props.params - locale
 * @returns Metadata
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const flows = getIntlayer("auth-flows", locale);
  return {
    title: displayText(flows["metadata.acceptInvitation.title"]),
    description: displayText(flows["metadata.acceptInvitation.description"]),
  };
}
