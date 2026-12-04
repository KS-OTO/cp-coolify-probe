"use client";

/**
 * 向导第 4 步：确认（只读汇总，提交由此步触发）。
 *
 * 密钥只显示状态（未修改 / 将更新 / 已填写 / 为空），永不回显明文。
 */
import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import type { RoleClaim, ProviderForm } from "./oauth-provider-form";
import type { WizardStepFieldsProps } from "./oauth-wizard-steps";

interface ReviewRowProps {
  /** 字段名 */
  label: ReactNode;
  /** 只读值 */
  value: ReactNode;
}

function ReviewRow({ label, value }: ReviewRowProps): ReactNode {
  return (
    <div className="grid grid-cols-[minmax(0,9rem)_1fr] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-all">{value}</dd>
    </div>
  );
}

/** 密钥状态：仅展示状态，永不回显明文。 */
function SecretStatus({ form }: { form: ProviderForm }): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  if (!form.clientSecret.trim()) {
    return form.item ? content.reviewSecretUnchanged : content.reviewSecretEmpty;
  }
  return form.item ? content.reviewSecretWillUpdate : content.reviewSecretProvided;
}

/** 角色来源文案。 */
function RoleClaimValue({ roleClaim }: { roleClaim: RoleClaim }): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  if (roleClaim === "roles") return content.roleClaimRoles;
  if (roleClaim === "type") return content.roleClaimType;
  return content.roleClaimNone;
}

/** 唯一字段文案（空数组展示「未设置」）。 */
function UniqueFieldsValue({ fields }: { fields: string[] }): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  if (fields.length === 0) return content.reviewNone;
  return fields
    .map((field) => String(field === "id" ? content.uniqueFieldId : content.uniqueFieldEmail))
    .join(", ");
}

function ReviewConnectionRows({ form }: { form: ProviderForm }): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <>
      <ReviewRow
        label={content.formType}
        value={form.type === "oidc" ? content.typeOidc : content.typeOauth2}
      />
      {form.type === "oidc" ? (
        <ReviewRow label={content.formDiscoveryUrl} value={form.discoveryUrl.trim()} />
      ) : (
        <>
          <ReviewRow
            label={content.formAuthorizationUrl}
            value={form.authorizationUrl.trim() || content.reviewNone}
          />
          <ReviewRow
            label={content.formTokenUrl}
            value={form.tokenUrl.trim() || content.reviewNone}
          />
          <ReviewRow
            label={content.formUserinfoUrl}
            value={form.userinfoUrl.trim() || content.reviewNone}
          />
        </>
      )}
      <ReviewRow label={content.formClientId} value={form.clientId.trim()} />
      <ReviewRow label={content.formClientSecret} value={<SecretStatus form={form} />} />
    </>
  );
}

function ReviewMappingRows({ form }: { form: ProviderForm }): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <>
      <ReviewRow
        label={content.formScopes}
        value={form.scopes.length ? form.scopes.join(", ") : content.reviewNone}
      />
      <ReviewRow
        label={content.formUniqueFields}
        value={<UniqueFieldsValue fields={form.uniqueFields} />}
      />
      <ReviewRow label={content.formSupportsRoles} value={form.supportsRoles ? "✓" : "—"} />
      <ReviewRow
        label={content.formRoleClaim}
        value={<RoleClaimValue roleClaim={form.roleClaim} />}
      />
      {!form.supportsRoles || form.roleClaim === "none" ? (
        <ReviewRow
          label={content.formDefaultLocalRole}
          value={form.defaultLocalRole.trim() || content.reviewNone}
        />
      ) : null}
    </>
  );
}

/**
 * 第 4 步：确认（只读汇总）。
 *
 * @param props - 字段组属性
 */
export function WizardReviewStep({ form }: WizardStepFieldsProps): ReactNode {
  const content = useIntlayer("admin-oauth-providers");
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{content.reviewHint}</p>
      <dl className="space-y-2 rounded-md border p-4">
        <ReviewRow label={content.formProviderId} value={form.providerId.trim()} />
        <ReviewRow label={content.formName} value={form.name.trim()} />
        <ReviewConnectionRows form={form} />
        <ReviewMappingRows form={form} />
        <ReviewRow
          label={content.formEnabled}
          value={form.enabled ? content.statusEnabled : content.statusDisabled}
        />
        <ReviewRow label={content.formSortOrder} value={form.sortOrder} />
      </dl>
    </div>
  );
}
