"use client";

import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { GATEWAY_TIMEZONES } from "@/lib/email/gateway-time";

import type { EmailContent } from "./smtp-fields";

/** 邮件网关单个账号草稿（勾选状态 + 三个路由参数） */
export interface RouteDraft {
  providerId: string;
  providerName: string;
  providerHost: string;
  selected: boolean;
  priority: number;
  dailyLimit: number;
  maxRetries: number;
  sentToday: number;
}

/** 单账号的三个数字配置。 */
function RouteInputs({
  draft,
  content,
  priorityConflict,
  patch,
}: {
  draft: RouteDraft;
  content: EmailContent;
  priorityConflict: boolean;
  patch(next: Partial<RouteDraft>): void;
}) {
  const invalid = priorityConflict ? true : undefined;
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor={`priority-${draft.providerId}`}>{content.gatewayPriority}</Label>
        <Input
          id={`priority-${draft.providerId}`}
          type="number"
          min={1}
          max={100}
          value={draft.priority}
          aria-invalid={invalid}
          onChange={(event) => patch({ priority: Number(event.target.value) })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`limit-${draft.providerId}`}>{content.gatewayDailyLimit}</Label>
        <Input
          id={`limit-${draft.providerId}`}
          type="number"
          min={1}
          max={1_000_000}
          value={draft.dailyLimit}
          onChange={(event) => patch({ dailyLimit: Number(event.target.value) })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`retries-${draft.providerId}`}>{content.gatewayRetries}</Label>
        <Input
          id={`retries-${draft.providerId}`}
          type="number"
          min={0}
          max={5}
          value={draft.maxRetries}
          onChange={(event) => patch({ maxRetries: Number(event.target.value) })}
        />
      </div>
    </div>
  );
}

/** 单账号卡片：勾选、当日用量与路由参数。 */
export function RouteCard({
  draft,
  content,
  priorityConflict,
  patch,
}: {
  draft: RouteDraft;
  content: EmailContent;
  priorityConflict: boolean;
  patch(next: Partial<RouteDraft>): void;
}) {
  return (
    <div className="rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Switch
            id={`gateway-${draft.providerId}`}
            checked={draft.selected}
            onCheckedChange={(next) => patch({ selected: next })}
          />
          <div>
            <Label htmlFor={`gateway-${draft.providerId}`}>{draft.providerName}</Label>
            <p className="text-muted-foreground text-xs">{draft.providerHost}</p>
          </div>
        </div>
        {draft.selected ? (
          <Badge variant="secondary">
            {content.gatewaySentToday
              .replace("{{sent}}", String(draft.sentToday))
              .replace("{{limit}}", String(draft.dailyLimit))}
          </Badge>
        ) : (
          <Badge variant="outline">{content.gatewayNotSelected}</Badge>
        )}
      </div>
      {draft.selected && (
        <RouteInputs
          draft={draft}
          content={content}
          priorityConflict={priorityConflict}
          patch={patch}
        />
      )}
    </div>
  );
}

/** 网关头部：每日额度重置时区 + 已勾选账号数。 */
export function GatewayHeader({
  content,
  timezone,
  count,
  onTimezoneChange,
}: {
  content: EmailContent;
  timezone: string;
  count: number;
  onTimezoneChange(value: string): void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="gateway-timezone">{content.gatewayTimezone}</Label>
        <Select value={timezone} onValueChange={(value) => onTimezoneChange(value ?? "UTC")}>
          <SelectTrigger id="gateway-timezone" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GATEWAY_TIMEZONES.map((zone) => (
              <SelectItem key={zone} value={zone}>
                {zone}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-muted-foreground text-xs">{content.gatewayTimezoneHint}</p>
      </div>
      <div className="flex items-end">
        <p className="text-muted-foreground text-sm">
          {content.gatewayEnabledCount.replace("{{count}}", String(count))}
        </p>
      </div>
    </div>
  );
}

/** 网关保存反馈：优先级冲突、未勾选、保存错误与成功提示。 */
export function GatewayFeedback({
  content,
  priorityConflict,
  needRoute,
  error,
  saved,
}: {
  content: EmailContent;
  priorityConflict: boolean;
  needRoute: boolean;
  error: string | null;
  saved: boolean;
}) {
  return (
    <>
      {priorityConflict && (
        <p className="text-destructive text-sm" role="alert">
          {content.gatewayPriorityConflict}
        </p>
      )}
      {needRoute && (
        <p className="text-destructive text-sm" role="alert">
          {content.gatewayNeedRoute}
        </p>
      )}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      {saved && <p className="text-success text-sm">{content.gatewaySaved}</p>}
    </>
  );
}

/** 账号列表：已接入按优先级在前，未接入在后。 */
export function GatewayRouteList({
  drafts,
  content,
  priorityConflict,
  patch,
}: {
  drafts: readonly RouteDraft[];
  content: EmailContent;
  priorityConflict: boolean;
  patch(providerId: string, next: Partial<RouteDraft>): void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {drafts.map((draft) => (
        <RouteCard
          key={draft.providerId}
          draft={draft}
          content={content}
          priorityConflict={priorityConflict}
          patch={(next) => patch(draft.providerId, next)}
        />
      ))}
    </div>
  );
}
