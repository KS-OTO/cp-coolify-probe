"use client";

import type { Organization } from "better-auth/client";

import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization";
import { useAuth, useAuthPlugin } from "@better-auth-ui/react";
import { useSetActiveOrganization } from "@better-auth-ui/react/plugins/organization";
import { Settings as SettingsIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Item, ItemActions } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { organizationPlugin } from "@/lib/auth/organization-plugin";

import { OrganizationView } from "./organization-view";

export type OrganizationRowProps = {
  organization: Organization;
};

/**
 * Single organization row: logo and labels via `OrganizationView`, plus a Manage action.
 */
export function OrganizationRow({ organization }: OrganizationRowProps) {
  const { authClient, basePaths, navigate } = useAuth<OrganizationAuthClient>();
  const {
    localization: organizationLocalization,
    viewPaths: organizationViewPaths,
    slug,
    slugPrefix,
  } = useAuthPlugin(organizationPlugin);

  const { mutateAsync: setActiveOrganization, isPending: setActivePending } =
    useSetActiveOrganization(authClient);

  /**
   * 进入组织管理：先 `setActiveOrganization` 落库，再同步路由（A-32/A-44）。
   *
   * 旧实现在 `slug !== undefined` 时只导航、从不写 active organization，导致
   * 侧边栏组织名恒为占位、刷新后丢失当前租户。`slug === undefined`（无 slug 的
   * 组织页形态）留在当前视图形态，其余（`string` slug 形态与个人路由 `null`）
   * 导航到显式 `@slug` 形态——路由仍是权限数据源，落库只服务于「当前租户」展示
   * 与刷新持久性。
   */
  async function manageOrganization() {
    try {
      await setActiveOrganization({ organizationId: organization.id });
    } catch {
      // 落库失败不阻断进入：官方端点会以路由 slug 为准取数
    }
    navigate({
      to:
        slug === undefined
          ? `${basePaths.organization}/${organizationViewPaths.organization.settings}`
          : `${basePaths.organization}/${slugPrefix}${organization.slug}/${organizationViewPaths.organization.settings}`,
    });
  }

  return (
    <Item>
      <OrganizationView className="flex-1" organization={organization} />
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          disabled={setActivePending}
          onClick={() => {
            void manageOrganization();
          }}
          aria-label={organizationLocalization.manage}
        >
          {setActivePending ? <Spinner /> : <SettingsIcon />}

          {organizationLocalization.manage}
        </Button>
      </ItemActions>
    </Item>
  );
}
