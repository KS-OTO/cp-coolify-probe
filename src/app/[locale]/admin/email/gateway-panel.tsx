"use client";

import { useMemo } from "react";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import type { ProviderRow } from "./email-management-view";
import { hasPriorityConflict, useGatewayData, useGatewaySave } from "./gateway-panel-state";
import {
  GatewayFeedback,
  GatewayHeader,
  GatewayRouteList,
  type RouteDraft,
} from "./gateway-route-card";

/** 邮件网关：从账号池勾选路由，配置优先级、每日上限与切换前重试次数。 */
export function GatewayPanel({ providers }: { providers: readonly ProviderRow[] }) {
  const content = useIntlayer("admin-email");
  const { timezone, setTimezone, drafts, setDrafts, loading, error, setError, applySettings } =
    useGatewayData(providers);
  const selected = drafts.filter((draft) => draft.selected);
  const priorityConflict = useMemo(() => hasPriorityConflict(selected), [selected]);
  const { saving, saved, setSaved, onSave } = useGatewaySave({
    timezone,
    selected,
    priorityConflict,
    content,
    setError,
    applySettings,
  });

  /** 更新单条草稿并清除已保存/错误提示。 */
  const patch = (providerId: string, next: Partial<RouteDraft>) => {
    setSaved(false);
    setError(null);
    setDrafts((prev) =>
      prev.map((draft) => (draft.providerId === providerId ? { ...draft, ...next } : draft)),
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.gateway}</CardTitle>
        <CardDescription>{content.gatewayDescription}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <GatewayHeader
          content={content}
          timezone={timezone}
          count={selected.length}
          onTimezoneChange={setTimezone}
        />
        {loading ? (
          <p className="text-muted-foreground text-sm">{content.loading}</p>
        ) : drafts.length === 0 ? (
          <p className="text-muted-foreground text-sm">{content.gatewayEmpty}</p>
        ) : (
          <GatewayRouteList
            drafts={drafts}
            content={content}
            priorityConflict={priorityConflict}
            patch={patch}
          />
        )}
        <p className="text-muted-foreground text-xs">{content.gatewayRetriesHint}</p>
        <GatewayFeedback
          content={content}
          priorityConflict={priorityConflict}
          needRoute={drafts.length > 0 && selected.length === 0}
          error={error}
          saved={saved}
        />
        <div className="flex justify-end">
          <Button
            onClick={() => void onSave()}
            disabled={saving || priorityConflict || selected.length === 0}
          >
            {saving ? content.saving : content.gatewaySave}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
