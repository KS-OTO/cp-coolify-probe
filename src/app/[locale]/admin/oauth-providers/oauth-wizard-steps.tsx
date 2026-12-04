"use client";

/**
 * OAuth 提供方 4 步向导的步骤内容（基础 / 凭据 / 范围与映射 / 确认）。
 *
 * 字段与校验逻辑单源于 oauth-provider-form.ts；本文件只负责渲染，
 * 所有值由父级 form 持有，因此前进/回退不会丢失输入。
 */
import { useState, type ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabeledSelectField } from "@/components/ui/labeled-select-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { asEnum } from "@/db/rows";

import type { ProviderForm } from "./oauth-provider-form";

/** 步骤字段组属性 */
export interface WizardStepFieldsProps {
  /** 当前表单（父级持有） */
  form: ProviderForm;
  /** 字段变更回调（合并到父级表单） */
  onChange: (patch: Partial<ProviderForm>) => void;
}

/** 常用 scope 预设（其余 scope 可自定义添加） */
const SCOPE_PRESETS = ["openid", "profile", "email", "roles"] as const;

/** 唯一字段候选（与契约 §2.3 一致；username 需 username 插件，P2 不加） */
const UNIQUE_FIELD_OPTIONS = [
  { value: "email", labelKey: "uniqueFieldEmail" },
  { value: "id", labelKey: "uniqueFieldId" },
] as const;

// ---------------------------------------------------------------------------
// 第 1 步：基础信息
// ---------------------------------------------------------------------------
function BasicIdentityFields({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="provider-id">{content.formProviderId}</Label>
        <Input
          id="provider-id"
          placeholder={content.providerIdPlaceholder}
          value={form.providerId}
          disabled={!!form.item}
          onChange={(e) => onChange({ providerId: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="provider-name">{content.formName}</Label>
        <Input
          id="provider-name"
          placeholder={content.namePlaceholder}
          value={form.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </div>
      <LabeledSelectField
        label={content.formType}
        value={form.type}
        onValueChange={(value) =>
          onChange({ type: asEnum(value, ["oidc", "oauth2"] as const, "oidc") })
        }
      >
        <SelectItem value="oidc">{content.typeOidc}</SelectItem>
        <SelectItem value="oauth2">{content.typeOauth2}</SelectItem>
      </LabeledSelectField>
    </>
  );
}

function BasicEndpointFields({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  if (form.type === "oidc") {
    return (
      <div className="space-y-1.5">
        <Label htmlFor="provider-discovery">{content.formDiscoveryUrl}</Label>
        <Input
          id="provider-discovery"
          placeholder="https://accounts.google.com/.well-known/openid-configuration"
          value={form.discoveryUrl}
          onChange={(e) => onChange({ discoveryUrl: e.target.value })}
        />
      </div>
    );
  }
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor="provider-auth-url">{content.formAuthorizationUrl}</Label>
        <Input
          id="provider-auth-url"
          placeholder={content.urlPlaceholder}
          value={form.authorizationUrl}
          onChange={(e) => onChange({ authorizationUrl: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="provider-token-url">{content.formTokenUrl}</Label>
        <Input
          id="provider-token-url"
          placeholder={content.urlPlaceholder}
          value={form.tokenUrl}
          onChange={(e) => onChange({ tokenUrl: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="provider-userinfo-url">{content.formUserinfoUrl}</Label>
        <Input
          id="provider-userinfo-url"
          placeholder={content.urlPlaceholder}
          value={form.userinfoUrl}
          onChange={(e) => onChange({ userinfoUrl: e.target.value })}
        />
      </div>
    </>
  );
}

function BasicStatusFields({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-1.5">
        <Label htmlFor="provider-enabled">{content.formEnabled}</Label>
        <Switch
          id="provider-enabled"
          checked={form.enabled}
          onCheckedChange={(enabled) => onChange({ enabled })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="provider-sort">{content.formSortOrder}</Label>
        <Input
          id="provider-sort"
          type="number"
          min={0}
          className="w-28"
          value={form.sortOrder}
          onChange={(e) => onChange({ sortOrder: e.target.value })}
        />
      </div>
    </div>
  );
}

/**
 * 第 1 步：基础信息（Provider ID / 名称 / 协议 / 端点 / 启用与排序）。
 *
 * @param props - 字段组属性
 */
export function WizardBasicStep({ form, onChange }: WizardStepFieldsProps): ReactNode {
  return (
    <div className="space-y-4">
      <BasicIdentityFields form={form} onChange={onChange} />
      <BasicEndpointFields form={form} onChange={onChange} />
      <BasicStatusFields form={form} onChange={onChange} />
    </div>
  );
}

/**
 * 第 2 步：凭据（Client ID / Client Secret，密钥永不回显，编辑留空 = 不改）。
 *
 * @param props - 字段组属性
 */
export function WizardCredentialsStep({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const shared = useIntlayer("admin-pages");
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="provider-client-id">{content.formClientId}</Label>
        <Input
          id="provider-client-id"
          value={form.clientId}
          onChange={(e) => onChange({ clientId: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="provider-secret">{content.formClientSecret}</Label>
        <Input
          id="provider-secret"
          type="password"
          autoComplete="new-password"
          value={form.clientSecret}
          onChange={(e) => onChange({ clientSecret: e.target.value })}
        />
        <p className="text-xs text-muted-foreground">{content.credentialsHint}</p>
        {form.item ? (
          <p className="text-xs text-muted-foreground">
            {shared["admin-pages.keepBlankUnchanged"]}
          </p>
        ) : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 第 3 步：范围与映射
// ---------------------------------------------------------------------------
/** 自定义 scope 输入（支持逗号 / 空白分隔一次添加多个） */
function CustomScopeAdder({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const [customScope, setCustomScope] = useState("");
  const addCustomScope = () => {
    const additions = customScope
      .split(/[\s,]+/)
      .map((scope) => scope.trim())
      .filter(Boolean);
    if (additions.length === 0) return;
    onChange({ scopes: Array.from(new Set([...form.scopes, ...additions])) });
    setCustomScope("");
  };
  return (
    <div className="flex items-end gap-2">
      <div className="flex-1 space-y-1.5">
        <Label htmlFor="provider-custom-scope">{content.customScopePlaceholder}</Label>
        <Input
          id="provider-custom-scope"
          value={customScope}
          placeholder={content.customScopePlaceholder}
          onChange={(e) => setCustomScope(e.target.value)}
          onKeyDown={(e) => {
            // 中文/日文输入法组词中的回车不得触发提交
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") {
              e.preventDefault();
              addCustomScope();
            }
          }}
        />
      </div>
      <Button type="button" variant="outline" onClick={addCustomScope}>
        {content.addScope}
      </Button>
    </div>
  );
}

function ScopeFieldset({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  const customScopes = form.scopes.filter(
    (scope) => !(SCOPE_PRESETS as readonly string[]).includes(scope),
  );
  const togglePreset = (scope: string, checked: boolean) => {
    onChange({
      scopes: checked
        ? Array.from(new Set([...form.scopes, scope]))
        : form.scopes.filter((value) => value !== scope),
    });
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{content.formScopes}</legend>
      <div className="flex flex-wrap gap-3">
        {SCOPE_PRESETS.map((scope) => (
          <label key={scope} className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={form.scopes.includes(scope)}
              onChange={(e) => togglePreset(scope, e.target.checked)}
              className="size-4"
            />
            <code className="text-xs">{scope}</code>
          </label>
        ))}
      </div>
      {customScopes.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {customScopes.map((scope) => (
            <Badge key={scope} variant="secondary" className="gap-1">
              <code className="text-xs">{scope}</code>
              <button
                type="button"
                aria-label={`${content.removeScope}: ${scope}`}
                onClick={() => onChange({ scopes: form.scopes.filter((v) => v !== scope) })}
                className="leading-none text-muted-foreground hover:text-foreground"
              >
                ×
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
      <CustomScopeAdder form={form} onChange={onChange} />
      <p className="text-xs text-muted-foreground">{content.scopesHint}</p>
    </fieldset>
  );
}

function UniqueFieldsFieldset({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <div className="space-y-1.5">
      <Label>{content.formUniqueFields}</Label>
      <div className="flex flex-wrap gap-3">
        {UNIQUE_FIELD_OPTIONS.map((field) => (
          <label key={field.value} className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              checked={form.uniqueFields.includes(field.value)}
              onChange={(e) =>
                onChange({
                  uniqueFields: e.target.checked
                    ? [...form.uniqueFields, field.value]
                    : form.uniqueFields.filter((value) => value !== field.value),
                })
              }
              className="size-4"
            />
            {content[field.labelKey]}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{content.uniqueFieldsHint}</p>
    </div>
  );
}

interface DefaultRoleSelectProps extends WizardStepFieldsProps {
  /** 触发器 id（用于测试与 Label 关联） */
  selectId: string;
}

function DefaultRoleSelect({ form, onChange, selectId }: DefaultRoleSelectProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <Select
      value={form.defaultLocalRole}
      onValueChange={(value) => onChange({ defaultLocalRole: value })}
    >
      <SelectTrigger id={selectId} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="normal-user">{content.optionRoleNormalUser}</SelectItem>
        <SelectItem value="paid-user">{content.optionRolePaidUser}</SelectItem>
      </SelectContent>
    </Select>
  );
}

function RoleMappingFields({ form, onChange }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <>
      <div className="flex items-center justify-between gap-4 rounded-md border p-3">
        <div className="space-y-1">
          <Label htmlFor="provider-supports-roles">{content.formSupportsRoles}</Label>
          <p className="text-xs text-muted-foreground">{content.supportsRolesHint}</p>
        </div>
        <Switch
          id="provider-supports-roles"
          checked={form.supportsRoles}
          onCheckedChange={(supportsRoles) => onChange({ supportsRoles })}
        />
      </div>
      {!form.supportsRoles ? (
        <div className="space-y-1.5">
          <Label htmlFor="provider-default-role">{content.formDefaultLocalRole}</Label>
          <DefaultRoleSelect form={form} onChange={onChange} selectId="provider-default-role" />
          <p className="text-xs text-muted-foreground">{content.defaultLocalRoleHint}</p>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <Label>{content.formRoleClaim}</Label>
            <Select
              value={form.roleClaim}
              onValueChange={(value) =>
                onChange({ roleClaim: asEnum(value, ["roles", "type", "none"] as const, "none") })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="roles">{content.roleClaimRoles}</SelectItem>
                <SelectItem value="type">{content.roleClaimType}</SelectItem>
                <SelectItem value="none">{content.roleClaimNone}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{content.roleClaimHint}</p>
          </div>
          {form.roleClaim === "none" ? (
            <div className="space-y-1.5">
              <Label htmlFor="provider-default-role-none">{content.formDefaultLocalRole}</Label>
              <DefaultRoleSelect
                form={form}
                onChange={onChange}
                selectId="provider-default-role-none"
              />
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">{content.supportsRolesRuleHint}</p>
        </>
      )}
    </>
  );
}

/**
 * 第 3 步：范围与映射（scopes 多选 + 唯一字段 + 角色 claim 映射）。
 *
 * @param props - 字段组属性
 */
export function WizardMappingStep({ form, onChange }: WizardStepFieldsProps): ReactNode {
  return (
    <div className="space-y-5">
      <ScopeFieldset form={form} onChange={onChange} />
      <UniqueFieldsFieldset form={form} onChange={onChange} />
      <RoleMappingFields form={form} onChange={onChange} />
    </div>
  );
}
