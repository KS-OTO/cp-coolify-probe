"use client";

import { useAuth } from "@better-auth-ui/react";
import { cn } from "cn";

import { ActiveSessions } from "./active-sessions";
import { ChangePassword } from "./change-password";
import { LinkedAccounts } from "./linked-accounts";

export type SecuritySettingsProps = {
  className?: string | undefined;
};

/**
 * Renders the security settings layout including password management, linked accounts, and active sessions.
 *
 * ChangePassword is rendered when password authentication is enabled; LinkedAccounts is rendered when social providers are present.
 * Each registered auth plugin may contribute `securityCards` (for example passkeys, delete-user, api-key).
 *
 * @remarks 入口收敛（本流职责，勿在此新增业务卡片）：
 * - A-68：`apiKeyPlugin` 已通过 `securityCards` 在下方渲染一份 API Key 列表，
 *   `/dashboard/settings/api-keys` 段是官方认可的全量管理入口；本页**不再新增**
 *   第二处 API Key 入口（插件文件归 W4，本流只负责设置侧去重与注释）。
 * - A-70：「最近登录」（`recent-logins.tsx`）是 Server Component，不能作为客户端
 *   组件的 JSX child 传入，因此由路由层 `[path]/page.tsx` 在本容器之后渲染，
 *   视觉位置等价于「活跃会话之后」。
 *
 * @param className - Optional additional CSS class names for the outer container.
 * @returns The security settings container as a JSX element.
 */
export function SecuritySettings({ className }: SecuritySettingsProps) {
  const { emailAndPassword, plugins, socialProviders } = useAuth();

  return (
    <div className={cn("flex w-full flex-col gap-4 md:gap-6", className)}>
      {emailAndPassword?.enabled && <ChangePassword />}
      {!!socialProviders?.length && <LinkedAccounts />}
      <ActiveSessions />
      {plugins.flatMap(
        (plugin) =>
          plugin.securityCards?.map((Card, index) => (
            <Card key={`${plugin.id}-${index.toString()}`} />
          )) ?? [],
      )}
    </div>
  );
}
