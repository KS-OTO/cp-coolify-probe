"use client";

import { type ComponentProps, type ReactElement, useState } from "react";

import type { Organization } from "better-auth/client";

import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization";
import { useAuth, useAuthPlugin, useSession } from "@better-auth-ui/react";
import {
  useActiveOrganization,
  useListOrganizations,
  useSetActiveOrganization,
} from "@better-auth-ui/react/plugins/organization";
import { cn } from "cn";
import { ChevronsUpDown, PlusCircle, Settings as SettingsIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { organizationPlugin } from "@/lib/auth/organization-plugin";

import { UserView } from "../user/user-view";
import { CreateOrganizationDialog } from "./create-organization-dialog";
import { OrganizationView } from "./organization-view";

/** Props for the `OrganizationSwitcher` component. */
export type OrganizationSwitcherProps = {
  className?: string | undefined;
  align?: "center" | "end" | "start";
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  trigger?: ReactElement<ComponentProps<typeof DropdownMenuTrigger>>;
  hideCreate?: boolean;
  hidePersonal?: boolean;
  hideSettings?: boolean;
  hideSlug?: boolean;
  setActive?: (organization: Organization | null) => void;
};

/**
 * Renders an organizations dropdown with a trigger button,
 * header summary, and a menu of organizations to switch to.
 */
export function OrganizationSwitcher({
  className,
  align,
  side,
  sideOffset,
  hideCreate,
  hidePersonal,
  hideSettings,
  hideSlug: hideSlugProp,
  setActive,
  trigger,
}: OrganizationSwitcherProps) {
  const { authClient, navigate, basePaths, localization, viewPaths, Link } =
    useAuth<OrganizationAuthClient>();
  const { data: session, isPending: sessionPending } = useSession(authClient);
  const {
    localization: organizationLocalization,
    viewPaths: organizationViewPaths,
    slug,
    slugPrefix,
    hideSlug: pluginHideSlug,
  } = useAuthPlugin(organizationPlugin);
  const hideSlug = hideSlugProp ?? pluginHideSlug ?? true;

  const { data: activeOrganization, isPending: activeOrganizationPending } =
    useActiveOrganization(authClient);

  const { data: organizations, isPending: organizationsPending } = useListOrganizations(authClient);

  const { mutateAsync: setActiveOrganization } = useSetActiveOrganization(authClient);

  const isPending =
    sessionPending || (!!session && (organizationsPending || activeOrganizationPending));

  const [createOpen, setCreateOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const otherOrganizations =
    organizations?.filter((organization) => organization.id !== activeOrganization?.id) ?? [];

  const hasOtherEntries = otherOrganizations.length > 0 || (!!activeOrganization && !hidePersonal);

  /**
   * 切换组织：先落库（官方 `POST /organization/set-active`），再同步路由（A-32/A-44）。
   *
   * - 落库让侧边栏「当前组织名」与刷新后的会话状态与所选租户一致（旧实现只导航、
   *   从不写 activeOrganization，`sessions.active_organization_id` 恒空）；
   * - 路由仍是权限数据源（官方 D5：不以 setActive 作为访问依据），因此落库失败
   *   不阻断导航；
   * - `slug` 三态：`undefined`（active-org 形态，如 `/organization/settings`）导航到
   *   显式 `@slug` 形态；`string`/`null`（slug 形态与个人路由）同样导航到 `@slug`。
   *
   * @param organization - 目标组织（null = 回到个人账户）
   */
  async function handleSetActive(organization: Organization | null) {
    setDropdownOpen(false);

    if (setActive) {
      setActive(organization);
      return;
    }

    try {
      await setActiveOrganization({ organizationId: organization?.id ?? null });
    } catch {
      // 落库失败（网络/权限）仍继续导航：数据源是路由 slug
    }

    navigate({
      to: organization
        ? `${basePaths.organization}/${slugPrefix}${organization.slug}/${organizationViewPaths.organization.settings}`
        : `${basePaths.settings}/${viewPaths.settings.account}`,
    });
  }

  return (
    <>
      <DropdownMenu open={dropdownOpen} onOpenChange={setDropdownOpen}>
        {trigger ?? (
          <DropdownMenuTrigger
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "h-auto px-2 py-2 text-left",
              className,
            )}
            disabled={!session || isPending}
          >
            {isPending ? (
              <OrganizationView isPending hideRole hideSlug={hideSlug} />
            ) : activeOrganization ? (
              <OrganizationView hideRole hideSlug={hideSlug} />
            ) : session && !hidePersonal ? (
              <UserView hideSubtitle={hideSlug} />
            ) : (
              <OrganizationView
                hideRole
                hideSlug={hideSlug}
                organization={{ name: organizationLocalization.organization }}
              />
            )}

            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
        )}

        <DropdownMenuContent
          {...(align !== undefined ? { align } : {})}
          {...(side !== undefined ? { side } : {})}
          {...(sideOffset !== undefined ? { sideOffset } : {})}
          className="min-w-64 max-w-svw"
        >
          {activeOrganization ? (
            <div className="flex items-center justify-between gap-4 p-2">
              <OrganizationView hideRole hideSlug={hideSlug} organization={activeOrganization} />

              {!hideSettings && (
                <Link
                  href={
                    slug
                      ? `${basePaths.organization}/${slugPrefix}${slug}/${organizationViewPaths.organization.settings}`
                      : `${basePaths.organization}/${organizationViewPaths.organization.settings}`
                  }
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  <SettingsIcon className="text-muted-foreground" />

                  {organizationLocalization.manage}
                </Link>
              )}
            </div>
          ) : !isPending && session?.user && !hidePersonal ? (
            <div className="flex items-center justify-between gap-4 p-2">
              <UserView hideSubtitle={hideSlug} />

              {!hideSettings && (
                <Link
                  href={`${basePaths.settings}/${viewPaths.settings.account}`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  <SettingsIcon className="text-muted-foreground" />

                  {localization.settings.settings}
                </Link>
              )}
            </div>
          ) : null}

          <DropdownMenuSeparator />

          {!!activeOrganization && !hidePersonal && (
            <DropdownMenuItem
              onClick={() => {
                void handleSetActive(null);
              }}
            >
              <UserView hideSubtitle={hideSlug} />
            </DropdownMenuItem>
          )}

          {otherOrganizations.map((organization) => (
            <DropdownMenuItem key={organization.id} onClick={() => handleSetActive(organization)}>
              <OrganizationView hideRole hideSlug={hideSlug} organization={organization} />
            </DropdownMenuItem>
          ))}

          {!hideCreate && (
            <>
              {hasOtherEntries && <DropdownMenuSeparator />}

              <DropdownMenuItem
                onClick={() => {
                  setDropdownOpen(false);
                  setCreateOpen(true);
                }}
              >
                <PlusCircle className="text-muted-foreground" />

                {organizationLocalization.createOrganization}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <CreateOrganizationDialog
        hideSlug={hideSlug}
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
    </>
  );
}
