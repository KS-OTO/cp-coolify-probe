"use client";

import { useState } from "react";

import type { ListedApiKey } from "@better-auth-ui/core/plugins/api-key";
import { useAuth, useAuthPlugin } from "@better-auth-ui/react";
import { Key, Pencil, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { apiKeyPlugin } from "@/lib/auth/api-key-plugin";
import { useAppFormatter } from "@/lib/i18n/use-app-formatter";

import { DeleteApiKeyDialog } from "./delete-api-key-dialog";
import { EditApiKeyDialog } from "./edit-api-key-dialog";

/** Date+time options shared by every timestamp in the row. */
const DATE_TIME_OPTIONS = { dateStyle: "medium", timeStyle: "short" } as const;

export type ApiKeyProps = {
  apiKey: ListedApiKey;
  /** Hide the row's delete button (e.g., when caller lacks `apiKey:delete`). */
  hideDelete?: boolean | undefined;
  /** Hide the row's edit button (e.g., when caller lacks `apiKey:update`). */
  hideUpdate?: boolean | undefined;
  /** Scope the delete payload to an organization (sets `configId`). */
  organizationId?: string | undefined;
};

export function ApiKey({ apiKey, hideDelete, hideUpdate, organizationId }: ApiKeyProps) {
  const { localization } = useAuth();
  const { localization: apiKeyLocalization } = useAuthPlugin(apiKeyPlugin);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const { formatDate } = useAppFormatter();

  const preview = `${apiKey.start}${"*".repeat(16)}`;

  return (
    <Item>
      <ItemMedia variant="icon">
        <Key />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{apiKey.name || apiKeyLocalization.apiKey}</ItemTitle>
        <ItemDescription className="font-mono">{preview}</ItemDescription>
        <ItemDescription>
          {apiKeyLocalization.created} {formatDate(new Date(apiKey.createdAt), DATE_TIME_OPTIONS)}
        </ItemDescription>
        <ItemDescription>
          {apiKey.expiresAt
            ? `${apiKeyLocalization.expires} ${formatDate(new Date(apiKey.expiresAt), DATE_TIME_OPTIONS)}`
            : apiKeyLocalization.neverExpires}
        </ItemDescription>
        <ItemDescription>
          {apiKey.enabled ? apiKeyLocalization.enabled : apiKeyLocalization.disabled}
          {` · ${apiKeyLocalization.requests}: ${apiKey.requestCount}`}
          {apiKey.remaining === null
            ? ""
            : ` · ${apiKeyLocalization.remaining}: ${apiKey.remaining}`}
        </ItemDescription>
        <ItemDescription>
          {apiKeyLocalization.lastRequest}:{" "}
          {apiKey.lastRequest
            ? formatDate(new Date(apiKey.lastRequest), DATE_TIME_OPTIONS)
            : apiKeyLocalization.neverRequested}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {!hideUpdate && (
          <>
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil />
              {apiKeyLocalization.editApiKey}
            </Button>
            <EditApiKeyDialog apiKey={apiKey} open={editOpen} onOpenChange={setEditOpen} />
          </>
        )}
        {!hideDelete && (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteOpen(true)}
              aria-label={apiKeyLocalization.deleteApiKey}
            >
              <X />

              {localization.settings.delete}
            </Button>

            <DeleteApiKeyDialog
              open={deleteOpen}
              onOpenChange={setDeleteOpen}
              apiKey={apiKey}
              organizationId={organizationId}
            />
          </>
        )}
      </ItemActions>
    </Item>
  );
}
