"use client";

import type { ComponentProps } from "react";

import { getOrganizationCardKey, useAuth } from "@better-auth-ui/react";
import { cn } from "cn";

import { OrganizationApiKeys } from "../api-key/organization-api-keys";
import { OrganizationDangerZone } from "./organization-danger-zone";
import { OrganizationProfile } from "./organization-profile";
import { TeamSwitcher } from "./team-switcher";

export type OrganizationSettingsProps = {
  className?: string | undefined;
  organizationId: string;
  organizationSlug: string;
};

/**
 * Organization settings UI: profile card, plugin-contributed cards
 * (`organizationCards`), then danger zone.
 */
export function OrganizationSettings({
  className,
  organizationId,
  organizationSlug,
  ...props
}: OrganizationSettingsProps & ComponentProps<"div">) {
  const { plugins } = useAuth();
  // 直接从已注册插件读取 teams，避免未注册时 useAuthPlugin 抛错
  const teams = (
    plugins.find((plugin) => plugin.id === "organization") as { teams?: unknown } | undefined
  )?.teams;

  return (
    <div className={cn("flex flex-col gap-4 md:gap-6", className)} {...props}>
      {teams ? (
        <div className="flex justify-end">
          <TeamSwitcher organizationId={organizationId} syncSession allowClear />
        </div>
      ) : null}
      <OrganizationProfile />

      {plugins.flatMap((plugin) =>
        plugin.organizationCards?.map((Card) => (
          <Card
            key={getOrganizationCardKey(plugin.id, Card)}
            organizationId={organizationId}
            organizationSlug={organizationSlug}
          />
        )),
      )}

      <OrganizationApiKeys organizationId={organizationId} organizationSlug={organizationSlug} />

      <OrganizationDangerZone />
    </div>
  );
}
