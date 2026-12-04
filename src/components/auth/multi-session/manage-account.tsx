"use client";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";

import type {
  ListDeviceSession,
  MultiSessionAuthClient,
} from "@better-auth-ui/core/plugins/multi-session";
import { useAuth, useAuthPlugin, useSession, useSignOut } from "@better-auth-ui/react";
import {
  useRevokeMultiSession,
  useSetActiveSession,
} from "@better-auth-ui/react/plugins/multi-session";
import { cn } from "cn";
import { ArrowLeftRight, LogOut, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";

import { UserView } from "@/components/auth/user/user-view";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Item, ItemActions } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { multiSessionPlugin } from "@/lib/auth/multi-session-plugin";

export type ManageAccountProps = {
  deviceSession?: ListDeviceSession | null | undefined;
  isPending?: boolean | undefined;
};

/**
 * Render a single account row with user info and switch/revoke controls.
 *
 * Shows the user's avatar and info. For the active session, shows a sign-out button.
 * For non-active sessions, shows a dropdown menu with switch and sign-out options.
 *
 * @param deviceSession - The device session object containing session and user data
 * @param isPending - Whether the device session is pending
 * @returns A JSX element containing the account row
 */
export function ManageAccount({ deviceSession, isPending }: ManageAccountProps) {
  const { authClient, localization, basePaths, viewPaths, navigate } =
    useAuth<MultiSessionAuthClient>();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { localization: multiSessionLocalization } = useAuthPlugin(multiSessionPlugin);
  const { data: session } = useSession(authClient);

  const { mutate: setActiveSession, isPending: isSwitching } = useSetActiveSession(authClient, {
    onSuccess: () => {
      queryClient.clear();
      router.refresh();
      window.scrollTo({ top: 0 });
    },
  });

  const { mutate: revokeSession, isPending: isRevoking } = useRevokeMultiSession(authClient, {
    onSuccess: () => toast.success(localization.settings.revokeSessionSuccess),
  });

  // 吊销「当前会话」= 退出登录：官方 revokeMultiSession 只失效多会话列表，
  // ["auth","getSession"] 仍命中缓存 → 界面继续显示已登录外壳而 API 全 401。
  const { mutate: signOut, isPending: isSigningOut } = useSignOut(authClient, {
    onSuccess: () => navigate({ to: `${basePaths.auth}/${viewPaths.auth.signIn}`, replace: true }),
    onError: () => navigate({ to: `${basePaths.auth}/${viewPaths.auth.signIn}`, replace: true }),
  });

  const isActive = deviceSession?.session.userId === session?.session.userId;
  const isBusy = isSwitching || isRevoking || isSigningOut;

  return (
    <Item>
      <UserView className="flex-1" user={deviceSession?.user} isPending={isPending} />
      <ItemActions>
        {deviceSession && isActive && (
          <Button
            className="shrink-0"
            variant="outline"
            size="sm"
            onClick={() => signOut()}
            disabled={isBusy}
          >
            {isSigningOut ? <Spinner /> : <LogOut />}
            {localization.auth.signOut}
          </Button>
        )}

        {deviceSession && !isActive && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "shrink-0")}
              disabled={isBusy}
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="min-w-fit">
              <DropdownMenuItem
                onClick={() =>
                  setActiveSession({
                    sessionToken: deviceSession.session.token,
                  })
                }
              >
                <ArrowLeftRight className="text-muted-foreground" />
                {multiSessionLocalization.switchAccount}
              </DropdownMenuItem>

              <DropdownMenuItem
                onClick={() =>
                  revokeSession({
                    sessionToken: deviceSession.session.token,
                  })
                }
              >
                <LogOut className="text-muted-foreground" />
                {localization.auth.signOut}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </ItemActions>
    </Item>
  );
}
