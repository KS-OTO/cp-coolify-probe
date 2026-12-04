"use client";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { StorageBackendDTO } from "@/data/storage-backends";
import type { StorageScopeRouteMap } from "@/data/storage-routing";
import { STORAGE_PUBLIC_SCOPES } from "@/lib/storage/admin";

/**
 * 构造 scope 路由回调（local → null）。
 *
 * @param scope - scope 标识
 * @param onChange - 路由变更回调
 * @returns Select onValueChange 回调
 */
export function routeChangeHandler(
  scope: string,
  onChange: (scope: string, backendId: string | null) => void,
): (value: string) => void {
  return (value) => onChange(scope, value === "local" ? null : value);
}

/** 后端状态行（启用/密钥/读写策略/最近测试） */
function BackendMeta({ backend }: { backend: StorageBackendDTO }) {
  const content = useIntlayer("admin-storage");
  const testLabel =
    backend.lastTestStatus === "success"
      ? content.testSuccess
      : backend.lastTestStatus === "failure"
        ? content.testFailure
        : content.testNever;
  return (
    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      <span className={backend.enabled ? "text-success" : "text-destructive"}>
        {backend.enabled ? content.enabledBadge : content.disabledBadge}
      </span>
      <span>·</span>
      <span>{backend.secretConfigured ? content.secretConfigured : content.secretMissing}</span>
      <span>·</span>
      <span className={backend.publicRead ? "text-success" : undefined}>
        {backend.publicRead ? content.publicReadBadge : content.privateReadBadge}
      </span>
      <span>·</span>
      <span>{testLabel}</span>
    </div>
  );
}

/** 后端卡片 */
export function BackendCard({
  backend,
  busy,
  usedScopes,
  onEdit,
  onDelete,
  onTest,
}: {
  backend: StorageBackendDTO;
  busy: boolean;
  usedScopes: string[];
  onEdit: () => void;
  onDelete: () => void;
  onTest: () => void;
}) {
  const content = useIntlayer("admin-storage");
  const providerLabel =
    backend.provider === "tencent-cos"
      ? content.providerCos
      : backend.provider === "aliyun-oss"
        ? content.providerOss
        : content.providerS3;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3">
          <span className="truncate">{backend.name}</span>
          <span className="text-muted-foreground text-xs">{providerLabel}</span>
        </CardTitle>
        <CardDescription>
          {backend.bucket} · {backend.region}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="break-all text-muted-foreground">{backend.endpoint}</p>
        <BackendMeta backend={backend} />
        <p className="text-xs text-muted-foreground">
          {usedScopes.length > 0
            ? `${content.usedByPrefix}${usedScopes.join(", ")}`
            : content.unused}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onTest}>
            {content.test}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onEdit}>
            {content.editBackend}
          </Button>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={onDelete}>
            {content.deleteBackend}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** 单个上传点路由行（含公开读能力提示） */
function RouteRow({
  scope,
  label,
  backend,
  value,
  backends,
  busy,
  onChange,
}: {
  scope: string;
  label: string;
  backend: StorageBackendDTO | undefined;
  value: string;
  backends: StorageBackendDTO[];
  busy: boolean;
  onChange: (scope: string, backendId: string | null) => void;
}) {
  const content = useIntlayer("admin-storage");
  const needsPublic = STORAGE_PUBLIC_SCOPES.includes(scope);
  return (
    <div className="grid items-start gap-2 sm:grid-cols-[1fr_240px]">
      <div className="space-y-1">
        <span className="text-sm">{label}</span>
        {needsPublic ? (
          <p className="text-muted-foreground text-xs">{content.publicScopeHint}</p>
        ) : null}
        {needsPublic && backend && !backend.publicRead ? (
          <p role="alert" className="text-destructive text-xs">
            {content.publicScopeBlocked}
          </p>
        ) : null}
      </div>
      <Select value={value} disabled={busy} onValueChange={routeChangeHandler(scope, onChange)}>
        <SelectTrigger aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="local">{content.localOption}</SelectItem>
          {backends.map((candidate) => (
            <SelectItem key={candidate.id} value={candidate.id}>
              {candidate.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** scope 路由表 */
export function RoutesCard({
  scopes,
  backends,
  routes,
  busy,
  onChange,
  onSave,
}: {
  scopes: readonly string[];
  backends: StorageBackendDTO[];
  routes: StorageScopeRouteMap;
  busy: boolean;
  onChange: (scope: string, backendId: string | null) => void;
  onSave: () => void;
}) {
  const content = useIntlayer("admin-storage");
  const labels: Record<string, string> = {
    "site-logo": String(content.scopeSiteLogo),
    avatar: String(content.scopeAvatar),
    document: String(content.scopeDocument),
    diagnostics: String(content.scopeDiagnostics),
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.routesTitle}</CardTitle>
        <CardDescription>{content.routesHint}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {scopes.map((scope) => {
          const value = routes[scope as keyof StorageScopeRouteMap] ?? "local";
          return (
            <RouteRow
              key={scope}
              scope={scope}
              label={labels[scope] ?? scope}
              backend={backends.find((backend) => backend.id === value)}
              value={value}
              backends={backends}
              busy={busy}
              onChange={onChange}
            />
          );
        })}
        <Button type="button" disabled={busy} onClick={onSave}>
          {content.saveRoutes}
        </Button>
      </CardContent>
    </Card>
  );
}
