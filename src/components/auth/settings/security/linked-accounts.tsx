"use client";

import { Fragment } from "react";

import { getProviderId } from "@better-auth-ui/core";
import { useAuth, useListAccounts } from "@better-auth-ui/react";
import { cn } from "cn";

import { Card, CardContent } from "@/components/ui/card";
import { ItemGroup, ItemSeparator } from "@/components/ui/item";

import { LinkedAccount } from "./linked-account";
import { SecurityRowSkeleton } from "./security-row-skeleton";

export type LinkedAccountsProps = {
  className?: string | undefined;
};

/**
 * Render a card showing linked social accounts and available social providers to link.
 *
 * Linked accounts (excluding the "credential" provider) are shown with an unlink control;
 * available providers are shown with a link control. Button states and labels reflect
 * ongoing link/unlink activity and use localization for provider-specific text.
 *
 * @returns A JSX element containing the linked accounts card
 */
export function LinkedAccounts({ className }: LinkedAccountsProps) {
  const {
    authClient,
    allowUnlinkingAllAccounts,
    localization,
    multipleAccountsPerProvider,
    socialProviders,
  } = useAuth();

  const { data: accounts, isPending } = useListAccounts(authClient);

  const linkedAccounts = accounts?.filter((account) => account.providerId !== "credential");
  const canUnlink = allowUnlinkingAllAccounts === true || (accounts?.length ?? 0) > 1;

  const linkedProviderIds = new Set(linkedAccounts?.map((a) => a.providerId));

  const availableProviders =
    multipleAccountsPerProvider === false
      ? socialProviders?.filter((provider) => !linkedProviderIds.has(getProviderId(provider)))
      : socialProviders;

  const allRows = [
    ...(linkedAccounts?.map((account) => ({
      key: account.id,
      account,
      provider:
        socialProviders?.find((provider) => getProviderId(provider) === account.providerId) ??
        account.providerId,
    })) ?? []),
    ...(availableProviders?.map((provider) => ({
      key: getProviderId(provider),
      account: undefined,
      provider,
    })) ?? []),
  ];

  return (
    <div>
      <h2 className="text-sm font-semibold mb-3">{localization.settings.linkedAccounts}</h2>

      <Card className={cn("p-0", className)}>
        <CardContent className="p-0">
          <ItemGroup className="gap-0">
            {isPending
              ? socialProviders?.map((provider, index) => (
                  <Fragment key={getProviderId(provider)}>
                    {index > 0 && <ItemSeparator />}
                    <SecurityRowSkeleton />
                  </Fragment>
                ))
              : allRows.map((row, index) => (
                  <Fragment key={row.key}>
                    {index > 0 && <ItemSeparator />}
                    <LinkedAccount
                      account={row.account}
                      canUnlink={canUnlink}
                      provider={row.provider}
                    />
                  </Fragment>
                ))}
          </ItemGroup>
        </CardContent>
      </Card>
    </div>
  );
}
