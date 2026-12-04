"use client";

import { useRef, useState, type RefObject } from "react";

import { useIntlayer } from "next-intlayer";
import { toast } from "sonner";

import { adminDeleteSiteLogo, adminUploadSiteLogo } from "@/actions/site-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

import { SettingsFormFooter } from "./settings-form-footer";
import type { GroupFormValues, SettingsGroupFormProps } from "./settings-groups";

/** 站点信息组表单值 */
export type SiteGroupValues = GroupFormValues<"site">;

/** 站点 logo 上传表单属性（除通用组属性外的即时提交回调） */
interface SiteSettingsFormProps extends SettingsGroupFormProps<SiteGroupValues> {
  /** logo 上传/删除已即时落库：同步页面表单与基线，避免误判为未保存 */
  onLogoCommitted?: (logo: string) => void;
}

interface SiteLogoFieldProps {
  logoUrl: string;
  hasLogo: boolean;
  busy: boolean;
  pending: boolean;
  error: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onFile: (file: File) => void;
  onRemove: () => void;
}

/** 站点基础字段（名称/地址/描述） */
function SiteFields({
  values,
  busy,
  onChange,
}: {
  values: SiteGroupValues;
  busy: boolean;
  onChange: (patch: Partial<SiteGroupValues>) => void;
}) {
  const content = useIntlayer("admin-system");
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="setting-site-name">{content.siteName}</Label>
        <Input
          id="setting-site-name"
          placeholder={content.siteNamePlaceholder}
          value={values.siteName}
          disabled={busy}
          onChange={(e) => onChange({ siteName: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="setting-site-url">{content.siteUrl}</Label>
        <Input
          id="setting-site-url"
          type="url"
          placeholder={content.siteUrlPlaceholder}
          value={values.siteUrl}
          disabled={busy}
          onChange={(e) => onChange({ siteUrl: e.target.value })}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="setting-site-description">{content.siteDescription}</Label>
        <Textarea
          id="setting-site-description"
          placeholder={content.siteDescriptionPlaceholder}
          value={values.siteDescription}
          disabled={busy}
          onChange={(e) => onChange({ siteDescription: e.target.value })}
        />
      </div>
    </>
  );
}

/** 站点 logo 预览 + 上传/移除 */
function SiteLogoField({
  logoUrl,
  hasLogo,
  busy,
  pending,
  error,
  fileInputRef,
  onFile,
  onRemove,
}: SiteLogoFieldProps) {
  const content = useIntlayer("admin-system");
  return (
    <div className="flex flex-col gap-3 rounded-md border p-4 sm:col-span-2">
      <div className="flex flex-wrap items-center gap-4">
        {/* 动态存储域名无法预先配置 next/image domains；此处只需固定尺寸预览 */}
        {/* oxlint-disable-next-line next/no-img-element */}
        <img
          src={logoUrl}
          alt={String(content.siteLogo)}
          width={64}
          height={64}
          className="size-16 rounded-md border object-contain"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">{content.siteLogo}</p>
          <p className="text-muted-foreground text-xs">{content.siteLogoHint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label={String(content.siteLogoUpload)}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {hasLogo ? content.siteLogoReplace : content.siteLogoUpload}
          </Button>
          {hasLogo ? (
            <Button type="button" variant="outline" disabled={busy} onClick={onRemove}>
              {content.siteLogoRemove}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** logo 即时上传状态与回调（与站点组保存解耦） */
function useSiteLogo(
  values: SiteGroupValues,
  onChange: (patch: Partial<SiteGroupValues>) => void,
  onLogoCommitted?: (logo: string) => void,
) {
  const content = useIntlayer("admin-system");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function commitLogo(url: string): void {
    if (onLogoCommitted) {
      onLogoCommitted(url);
      return;
    }
    onChange({ siteLogo: url });
  }

  async function uploadLogo(file: File): Promise<void> {
    setPending(true);
    setError(null);
    try {
      const result = await adminUploadSiteLogo(file);
      if (!result.ok || !result.data) {
        setError(result.error?.message ?? String(content.siteLogoUploadFailed));
        return;
      }
      commitLogo(result.data.url);
      toast.success(String(content.siteLogoSaved));
    } catch {
      setError(String(content.siteLogoUploadFailed));
    } finally {
      setPending(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function removeLogo(): Promise<void> {
    setPending(true);
    setError(null);
    try {
      const result = await adminDeleteSiteLogo();
      if (!result.ok) {
        setError(result.error?.message ?? String(content.siteLogoUploadFailed));
        return;
      }
      commitLogo("");
      toast.success(String(content.siteLogoRemoved));
    } catch {
      setError(String(content.siteLogoUploadFailed));
    } finally {
      setPending(false);
    }
  }

  return {
    fileInputRef,
    logoUrl: values.siteLogo || "/default-favicon.ico",
    hasLogo: Boolean(values.siteLogo),
    pending,
    error,
    onFile: (file: File) => void uploadLogo(file),
    onRemove: () => void removeLogo(),
  };
}

/**
 * 站点信息组独立表单（本组校验、本组保存，互不影响其它组）。
 *
 * logo 与其它字段不同：上传/删除立即写库并返回 URL，因此由
 * `onLogoCommitted` 同步父级表单基线；其余字段仍走本组保存。
 *
 * @param props - 本组值、pending/dirty 状态、错误消息与回调
 * @returns 站点信息表单 JSX
 */
export function SiteSettingsForm({
  values,
  disabled,
  pending,
  dirty,
  error,
  onSubmit,
  onChange,
  onLogoCommitted,
}: SiteSettingsFormProps) {
  const content = useIntlayer("admin-system");
  const logo = useSiteLogo(values, onChange, onLogoCommitted);
  const busy = disabled || pending || logo.pending;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      data-testid="settings-form-site"
      className="flex flex-col gap-3"
    >
      <Card>
        <CardHeader>
          <CardTitle>{content.groupSite}</CardTitle>
          <CardDescription>{content.groupSiteDescription}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <SiteFields values={values} busy={busy} onChange={onChange} />
          <SiteLogoField {...logo} busy={busy} />
        </CardContent>
      </Card>
      <SettingsFormFooter
        group="site"
        pending={pending}
        dirty={dirty}
        disabled={busy}
        error={error}
      />
    </form>
  );
}
