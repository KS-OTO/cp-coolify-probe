"use client";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";

import type {
  ListDeviceSession,
  MultiSessionAuthClient,
} from "@better-auth-ui/core/plugins/multi-session";
import { useAuth } from "@better-auth-ui/react";
import { useSetActiveSession } from "@better-auth-ui/react/plugins/multi-session";

import { UserView } from "@/components/auth/user/user-view";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";

export type SwitchAccountSubmenuItemProps = {
  deviceSession: ListDeviceSession;
};

/**
 * Render a dropdown menu item for switching to a different authenticated session.
 *
 * @param deviceSession - The device session to display and switch to when selected
 * @returns The switch account dropdown menu item as a JSX element
 */
export function SwitchAccountSubmenuItem({ deviceSession }: SwitchAccountSubmenuItemProps) {
  const { authClient } = useAuth<MultiSessionAuthClient>();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { mutate: setActiveSession, isPending } = useSetActiveSession(authClient, {
    // 官方 setActiveSession 只失效 auth/multi-session 查询键；已挂载页面的
    // RSC 内容与业务查询仍是上一账户数据（官方默认 navigate 为整页重载）。
    // 这里清空全量缓存并刷新 RSC，确保切换后列表/组织/资料同步到新账户。
    onSuccess: () => {
      queryClient.clear();
      router.refresh();
      window.scrollTo({ top: 0 });
    },
  });

  return (
    <DropdownMenuItem
      disabled={isPending}
      onClick={() => setActiveSession({ sessionToken: deviceSession.session.token })}
    >
      <UserView user={deviceSession.user} />

      {isPending && <Spinner className="ml-auto size-4" />}
    </DropdownMenuItem>
  );
}
