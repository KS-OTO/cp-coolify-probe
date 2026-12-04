"use client";

import { useIntlayer } from "next-intlayer";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { asEnum } from "@/db/rows";
import {
  isStorageProvider,
  resolveBackendEndpoint,
  resolveBackendPublicBase,
} from "@/lib/storage/provider-presets";

import type { BackendDraft } from "./storage-settings";

/** 字段级必填提示（无效时渲染） */
function FieldError({ show, message }: { show: boolean; message: string }) {
  if (!show) return null;
  return <p className="text-destructive text-xs">{message}</p>;
}

/**
 * 构造厂商切换回调（清空上一厂商 endpoint）。
 *
 * @param onChange - 草稿补丁回调
 * @param currentEndpoint - 当前 endpoint
 * @returns Select onValueChange 回调
 */
export function providerChangeHandler(
  onChange: (patch: Partial<BackendDraft>) => void,
  currentEndpoint: string,
): (value: string) => void {
  return (value) => {
    const provider = isStorageProvider(value) ? value : "s3-compatible";
    onChange({ provider, endpoint: provider === "s3-compatible" ? currentEndpoint : "" });
  };
}

/** 后端表单（新增/编辑共用） */
// oxlint-disable-next-line max-lines-per-function, complexity -- 存储桶表单字段较多（厂商/Endpoint/密钥/寻址）且含字段级校验
export function BackendForm({
  draft,
  busy,
  onChange,
  onSave,
  onTest,
  onCancel,
}: {
  draft: BackendDraft;
  busy: boolean;
  onChange: (patch: Partial<BackendDraft>) => void;
  onSave: () => void;
  onTest: () => void;
  onCancel: () => void;
}) {
  const content = useIntlayer("admin-storage");
  const isPreset = draft.provider !== "s3-compatible";
  let preview = draft.endpoint;
  try {
    preview = resolveBackendEndpoint({
      provider: draft.provider,
      endpoint: draft.endpoint,
      bucket: draft.bucket,
      region: draft.region,
    });
  } catch {
    preview = draft.endpoint;
  }
  /** 留空公开域名时的平台默认直链（OSS 为原生域名，不是 S3 Endpoint） */
  let publicBasePreview = "";
  try {
    publicBasePreview = resolveBackendPublicBase({
      provider: draft.provider,
      endpoint: draft.endpoint,
      bucket: draft.bucket,
      region: draft.region,
      publicBaseUrl: draft.publicBaseUrl,
      addressing: draft.addressing,
    });
  } catch {
    publicBasePreview = "";
  }
  const missing = {
    name: draft.name.trim().length === 0,
    region: draft.region.trim().length === 0,
    bucket: draft.bucket.trim().length === 0,
    accessKeyId: draft.accessKeyId.trim().length === 0,
    secret: !draft.id && draft.secret.trim().length === 0,
    endpoint: !isPreset && draft.endpoint.trim().length === 0,
  };
  const invalid = Object.values(missing).some(Boolean);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{draft.id ? content.editBackend : content.addBackend}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="storage-name">{content.name}</Label>
          <Input
            id="storage-name"
            value={draft.name}
            disabled={busy}
            aria-invalid={missing.name}
            onChange={(e) => onChange({ name: e.target.value })}
          />
          <FieldError show={missing.name} message={String(content.requiredField)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-provider">{content.provider}</Label>
          <Select
            value={draft.provider}
            disabled={busy}
            onValueChange={providerChangeHandler(onChange, draft.endpoint)}
          >
            <SelectTrigger id="storage-provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tencent-cos">{content.providerCos}</SelectItem>
              <SelectItem value="aliyun-oss">{content.providerOss}</SelectItem>
              <SelectItem value="s3-compatible">{content.providerS3}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-region">{content.region}</Label>
          <Input
            id="storage-region"
            value={draft.region}
            disabled={busy}
            aria-invalid={missing.region}
            onChange={(e) => onChange({ region: e.target.value })}
          />
          <FieldError show={missing.region} message={String(content.requiredField)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-bucket">{content.bucket}</Label>
          <Input
            id="storage-bucket"
            value={draft.bucket}
            disabled={busy}
            aria-invalid={missing.bucket}
            onChange={(e) => onChange({ bucket: e.target.value })}
          />
          <FieldError show={missing.bucket} message={String(content.requiredField)} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="storage-endpoint">{content.endpoint}</Label>
          <Input
            id="storage-endpoint"
            value={isPreset ? preview : draft.endpoint}
            disabled={busy || isPreset}
            aria-invalid={missing.endpoint}
            onChange={(e) => onChange({ endpoint: e.target.value })}
          />
          <FieldError show={missing.endpoint} message={String(content.requiredField)} />
          <p className="text-muted-foreground text-xs">{content.endpointHint}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-ak">{content.accessKeyId}</Label>
          <Input
            id="storage-ak"
            value={draft.accessKeyId}
            disabled={busy}
            aria-invalid={missing.accessKeyId}
            onChange={(e) => onChange({ accessKeyId: e.target.value })}
          />
          <FieldError show={missing.accessKeyId} message={String(content.requiredField)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-sk">{content.secret}</Label>
          <Input
            id="storage-sk"
            type="password"
            autoComplete="new-password"
            value={draft.secret}
            disabled={busy}
            aria-invalid={missing.secret}
            onChange={(e) => onChange({ secret: e.target.value })}
          />
          <FieldError show={missing.secret} message={String(content.requiredField)} />
          <p className="text-muted-foreground text-xs">{content.secretHint}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-public">{content.publicBaseUrl}</Label>
          <Input
            id="storage-public"
            value={draft.publicBaseUrl}
            placeholder={publicBasePreview}
            disabled={busy}
            onChange={(e) => onChange({ publicBaseUrl: e.target.value })}
          />
          <p className="text-muted-foreground text-xs">{content.publicBaseHint}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="storage-addressing">{content.addressing}</Label>
          <Select
            value={draft.addressing}
            disabled={busy || isPreset}
            onValueChange={(value) =>
              onChange({
                addressing: asEnum(value, ["auto", "virtual-hosted", "path"] as const, "auto"),
              })
            }
          >
            <SelectTrigger id="storage-addressing" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{content.addressingAuto}</SelectItem>
              <SelectItem value="virtual-hosted">{content.addressingVirtual}</SelectItem>
              <SelectItem value="path">{content.addressingPath}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between rounded-md border p-4 sm:col-span-2">
          <Label htmlFor="storage-enabled">{content.enabled}</Label>
          <Switch
            id="storage-enabled"
            checked={draft.enabled}
            disabled={busy}
            onCheckedChange={(enabled) => onChange({ enabled })}
          />
        </div>
        <div className="space-y-1.5 rounded-md border p-4 sm:col-span-2">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="storage-public-read">{content.publicRead}</Label>
            <Switch
              id="storage-public-read"
              checked={draft.publicRead}
              disabled={busy}
              onCheckedChange={(publicRead) => onChange({ publicRead })}
            />
          </div>
          <p className="text-muted-foreground text-xs">{content.publicReadHint}</p>
        </div>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="button" disabled={busy || invalid} onClick={onSave}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {busy ? content.saving : content.save}
          </Button>
          <Button type="button" variant="outline" disabled={busy || invalid} onClick={onTest}>
            {content.test}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {content.cancel}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
