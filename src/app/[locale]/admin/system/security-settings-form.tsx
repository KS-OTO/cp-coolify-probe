// oxlint-disable max-lines -- 安全策略四张卡共享同一组 values/onChange 契约；拆文件会重复穿透 props
"use client";

import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { CAPTCHA_ENDPOINT_OPTIONS, type CaptchaEndpoint } from "@/lib/auth/captcha-config";
import { LOGIN_METHOD_VALUES, type LoginMethod } from "@/lib/auth/login-methods";

import { SettingsFormFooter } from "./settings-form-footer";
import type { GroupFormValues, SettingsGroupFormProps } from "./settings-groups";

/** 安全策略组表单值（含注册设置与人机验证） */
export type SecurityGroupValues = GroupFormValues<"security">;

/**
 * captcha 生效端点 → 字典键。
 *
 * `satisfies Record<CaptchaEndpoint, …>` 强制与 `CAPTCHA_ENDPOINT_OPTIONS` 同步：
 * 新增端点漏配标签会在 typecheck 阶段失败（此前 `/forget-xxx` 拼错导致标签渲染为空）。
 */
const CAPTCHA_ENDPOINT_LABEL_KEYS = {
  "/sign-up/email": "captchaEndpointSignUp",
  "/sign-in/email": "captchaEndpointSignIn",
  "/request-password-reset": "captchaEndpointReset",
  "/change-password": "captchaEndpointChangePassword",
  "/sign-in/username": "captchaEndpointSignInUsername",
  "/sign-in/social": "captchaEndpointSignInSocial",
  "/email-otp/send-verification-otp": "captchaEndpointSendOtp",
  "/sign-in/email-otp": "captchaEndpointSignInEmailOtp",
  "/email-otp/request-password-reset": "captchaEndpointEmailOtpReset",
  "/phone-number/send-otp": "captchaEndpointPhoneSendOtp",
  "/phone-number/request-password-reset": "captchaEndpointPhoneReset",
  "/sign-in/phone-number": "captchaEndpointPhoneSignIn",
} as const satisfies Record<CaptchaEndpoint, string>;

/** 安全组各卡片的公共属性 */
interface SecurityCardProps {
  values: SecurityGroupValues;
  disabled: boolean;
  onChange: (patch: Partial<SecurityGroupValues>) => void;
}

/** 安全策略卡片（2FA / 会话超时 / 登录尝试上限） */
// oxlint-disable-next-line max-lines-per-function -- 会话/登录/密码三组字段共享同一组 values/onChange
function SecurityPolicyCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupSecurity}</CardTitle>
        <CardDescription>{content.groupSecurityDescription}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-4 rounded-md border p-4 sm:col-span-2">
          <Label htmlFor="setting-security-2fa">{content.securityTwoFactorRequired}</Label>
          <Switch
            id="setting-security-2fa"
            checked={values.securityTwoFactorRequired}
            disabled={disabled}
            onCheckedChange={(next) => onChange({ securityTwoFactorRequired: next })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting-session-timeout">{content.securitySessionTimeout}</Label>
          <Input
            id="setting-session-timeout"
            type="number"
            min={5}
            max={43200}
            value={values.securitySessionTimeoutMinutes}
            disabled={disabled}
            onChange={(e) => onChange({ securitySessionTimeoutMinutes: Number(e.target.value) })}
          />
        </div>
        <NumericSettingField
          id="setting-session-update-age"
          label={content.securitySessionUpdateAge}
          min={0}
          max={43200}
          value={values.securitySessionUpdateAgeMinutes}
          disabled={disabled}
          onValueChange={(value) => onChange({ securitySessionUpdateAgeMinutes: value })}
        />
        <div className="space-y-1.5">
          <Label htmlFor="setting-session-fresh">{content.securitySessionFresh}</Label>
          <Input
            id="setting-session-fresh"
            type="number"
            min={5}
            max={240}
            value={values.securitySessionFreshMinutes}
            disabled={disabled}
            onChange={(e) => onChange({ securitySessionFreshMinutes: Number(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting-max-login-attempts">{content.securityMaxLoginAttempts}</Label>
          <Input
            id="setting-max-login-attempts"
            type="number"
            min={5}
            max={100}
            value={values.securityMaxLoginAttempts}
            disabled={disabled}
            onChange={(e) => onChange({ securityMaxLoginAttempts: Number(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting-login-window">{content.securityLoginWindow}</Label>
          <Input
            id="setting-login-window"
            type="number"
            min={5}
            max={60}
            value={values.securityLoginWindowMinutes}
            disabled={disabled}
            onChange={(e) => onChange({ securityLoginWindowMinutes: Number(e.target.value) })}
          />
        </div>
      </CardContent>
    </Card>
  );
}

/** 密码策略卡片（长度 + HIBP 开关） */
function PasswordPolicyCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupPassword}</CardTitle>
        <CardDescription>{content.groupPasswordDescription}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="setting-password-min">{content.passwordMinLength}</Label>
          <Input
            id="setting-password-min"
            type="number"
            min={8}
            max={64}
            value={values.securityPasswordMinLength}
            disabled={disabled}
            onChange={(e) => onChange({ securityPasswordMinLength: Number(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting-password-max">{content.passwordMaxLength}</Label>
          <Input
            id="setting-password-max"
            type="number"
            min={64}
            max={128}
            value={values.securityPasswordMaxLength}
            disabled={disabled}
            onChange={(e) => onChange({ securityPasswordMaxLength: Number(e.target.value) })}
          />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-md border p-4 sm:col-span-2">
          <Label htmlFor="setting-password-breach">{content.passwordBreachCheck}</Label>
          <Switch
            id="setting-password-breach"
            checked={values.securityPasswordBreachCheck}
            disabled={disabled}
            onCheckedChange={(next) => onChange({ securityPasswordBreachCheck: next })}
          />
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {content.passwordBreachEnvHint}
        </p>
      </CardContent>
    </Card>
  );
}

/** 账号生命周期卡片（邮件投递未就绪时服务端强制关闭） */
function AccountLifecycleCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  const rows = [
    {
      id: "setting-require-email-verification",
      label: content.requireEmailVerification,
      checked: values.securityRequireEmailVerification,
      onCheckedChange: (next: boolean) => onChange({ securityRequireEmailVerification: next }),
    },
    {
      id: "setting-allow-change-email",
      label: content.allowChangeEmail,
      checked: values.securityAllowChangeEmail,
      onCheckedChange: (next: boolean) => onChange({ securityAllowChangeEmail: next }),
    },
    {
      id: "setting-allow-delete-account",
      label: content.allowDeleteAccount,
      checked: values.securityAllowDeleteAccount,
      onCheckedChange: (next: boolean) => onChange({ securityAllowDeleteAccount: next }),
    },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupAccountLifecycle}</CardTitle>
        <CardDescription>{content.groupAccountLifecycleDescription}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {rows.map((row) => (
          <div
            key={row.id}
            className="flex items-center justify-between gap-4 rounded-md border p-4"
          >
            <Label htmlFor={row.id}>{row.label}</Label>
            <Switch
              id={row.id}
              checked={row.checked}
              disabled={disabled}
              onCheckedChange={row.onCheckedChange}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

/** 数字设置项（2FA 卡片复用，统一 id/label/min/max 结构） */
function NumericSettingField({
  id,
  label,
  min,
  max,
  value,
  disabled,
  onValueChange,
}: {
  id: string;
  label: ReactNode;
  min: number;
  max: number;
  value: number;
  disabled: boolean;
  onValueChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        value={value}
        disabled={disabled}
        onChange={(e) => onValueChange(Number(e.target.value))}
      />
    </div>
  );
}

// oxlint-disable-next-line max-lines-per-function -- 2FA 策略字段共享同一组 values/onChange
function TwoFactorPolicyCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupTwoFactorPolicy}</CardTitle>
        <CardDescription>{content.groupTwoFactorPolicyDescription}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-4 rounded-md border p-4 sm:col-span-2">
          <Label htmlFor="setting-2fa-email-otp">{content.twoFactorEmailOtp}</Label>
          <Switch
            id="setting-2fa-email-otp"
            checked={values.securityTwoFactorEmailOtpEnabled}
            disabled={disabled}
            onCheckedChange={(next) => onChange({ securityTwoFactorEmailOtpEnabled: next })}
          />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-md border p-4 sm:col-span-2">
          <Label htmlFor="setting-2fa-allow-passwordless">
            {content.twoFactorAllowPasswordless}
          </Label>
          <Switch
            id="setting-2fa-allow-passwordless"
            checked={values.securityTwoFactorAllowPasswordless}
            disabled={disabled}
            onCheckedChange={(next) => onChange({ securityTwoFactorAllowPasswordless: next })}
          />
        </div>
        <NumericSettingField
          id="setting-2fa-trusted-days"
          label={content.twoFactorTrustedDays}
          min={0}
          max={365}
          value={values.securityTwoFactorTrustedDeviceDays}
          disabled={disabled}
          onValueChange={(value) => onChange({ securityTwoFactorTrustedDeviceDays: value })}
        />
        <NumericSettingField
          id="setting-2fa-lockout-attempts"
          label={content.twoFactorLockoutAttempts}
          min={5}
          max={20}
          value={values.securityTwoFactorLockoutAttempts}
          disabled={disabled}
          onValueChange={(value) => onChange({ securityTwoFactorLockoutAttempts: value })}
        />
        <NumericSettingField
          id="setting-2fa-lockout-minutes"
          label={content.twoFactorLockoutMinutes}
          min={5}
          max={60}
          value={values.securityTwoFactorLockoutMinutes}
          disabled={disabled}
          onValueChange={(value) => onChange({ securityTwoFactorLockoutMinutes: value })}
        />
        <NumericSettingField
          id="setting-2fa-backup-codes"
          label={content.twoFactorBackupCodes}
          min={5}
          max={20}
          value={values.securityTwoFactorBackupCodes}
          disabled={disabled}
          onValueChange={(value) => onChange({ securityTwoFactorBackupCodes: value })}
        />
      </CardContent>
    </Card>
  );
}

/** captcha 生效端点多选开关组 */
function CaptchaEndpointToggles({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  return (
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
      {CAPTCHA_ENDPOINT_OPTIONS.map((endpoint) => {
        const checked = (values.securityCaptchaEndpoints ?? []).includes(endpoint);
        const id = `setting-captcha-endpoint-${endpoint.replaceAll("/", "-")}`;
        return (
          <div
            key={endpoint}
            className="flex items-center justify-between gap-4 rounded-md border p-3"
          >
            <Label htmlFor={id}>{content[CAPTCHA_ENDPOINT_LABEL_KEYS[endpoint]]}</Label>
            <Switch
              id={id}
              checked={checked}
              disabled={disabled}
              onCheckedChange={(next) => {
                const current = values.securityCaptchaEndpoints ?? [];
                onChange({
                  securityCaptchaEndpoints: next
                    ? [...current, endpoint]
                    : current.filter((item) => item !== endpoint),
                });
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

/** 人机验证卡片（Cloudflare Turnstile） */
function CaptchaCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupCaptcha}</CardTitle>
        <CardDescription>{content.groupCaptchaDescription}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-4 rounded-md border p-4 sm:col-span-2">
          <div className="space-y-1">
            <Label htmlFor="setting-captcha-enabled">{content.captchaEnabled}</Label>
            <p className="text-muted-foreground text-xs">{content.captchaEndpointHint}</p>
          </div>
          <Switch
            id="setting-captcha-enabled"
            checked={values.securityCaptchaEnabled}
            disabled={disabled}
            onCheckedChange={(next) => onChange({ securityCaptchaEnabled: next })}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="setting-captcha-provider">{content.captchaProvider}</Label>
          <Select
            value={values.securityCaptchaProvider}
            onValueChange={() => onChange({ securityCaptchaProvider: "cloudflare-turnstile" })}
            disabled={disabled}
          >
            <SelectTrigger id="setting-captcha-provider" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cloudflare-turnstile">
                {content.captchaProviderTurnstile}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting-captcha-site-key">{content.captchaSiteKey}</Label>
          <Input
            id="setting-captcha-site-key"
            value={values.securityCaptchaSiteKey}
            placeholder={content.captchaSiteKeyPlaceholder}
            disabled={disabled}
            onChange={(e) => onChange({ securityCaptchaSiteKey: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="setting-captcha-secret">{content.captchaSecret}</Label>
          <Input
            id="setting-captcha-secret"
            type="password"
            autoComplete="new-password"
            value={values.securityCaptchaSecret}
            placeholder={content.captchaSecretPlaceholder}
            disabled={disabled}
            onChange={(e) => onChange({ securityCaptchaSecret: e.target.value })}
          />
          {values.securityCaptchaSecretConfigured ? (
            <p className="text-muted-foreground text-xs">{content.captchaSecretConfigured}</p>
          ) : null}
        </div>
        <CaptchaEndpointToggles values={values} disabled={disabled} onChange={onChange} />
      </CardContent>
    </Card>
  );
}

/** 登录方式 → 字典键（新增方式漏配标签会在 typecheck 失败） */
const LOGIN_METHOD_LABEL_KEYS = {
  password: "loginMethodPassword",
  magic_link: "loginMethodMagicLink",
  email_otp: "loginMethodEmailOtp",
} as const satisfies Record<LoginMethod, string>;

/** 登录方式卡片（多选，至少一种；与登录页能力面同源） */
function LoginMethodsCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  const selected = values.loginMethods ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupLoginMethods}</CardTitle>
        <CardDescription>{content.groupLoginMethodsDescription}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {LOGIN_METHOD_VALUES.map((method) => {
          const checked = selected.includes(method);
          const id = `setting-login-method-${method}`;
          // 最后一种启用方式不可关闭：服务端 zod 同样要求 min(1)
          const isLastEnabled = checked && selected.length === 1;
          return (
            <div
              key={method}
              className="flex items-center justify-between gap-4 rounded-md border p-4"
            >
              <Label htmlFor={id}>{content[LOGIN_METHOD_LABEL_KEYS[method]]}</Label>
              <Switch
                id={id}
                checked={checked}
                disabled={disabled || isLastEnabled}
                onCheckedChange={(next) => {
                  onChange({
                    loginMethods: next
                      ? [...selected, method]
                      : selected.filter((item) => item !== method),
                  });
                }}
              />
            </div>
          );
        })}
        <p className="text-muted-foreground text-xs">{content.loginMethodAtLeastOneHint}</p>
      </CardContent>
    </Card>
  );
}

/** 注册设置卡片（是否开放注册 / 唯一标识） */
function RegistrationCard({ values, disabled, onChange }: SecurityCardProps) {
  const content = useIntlayer("admin-system");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{content.groupRegistration}</CardTitle>
        <CardDescription>{content.groupRegistrationDescription}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-4 rounded-md border p-4 sm:col-span-2">
          <div className="space-y-1">
            <Label htmlFor="setting-registration">{content.registrationAllow}</Label>
            <p className="text-muted-foreground text-xs">{content.registrationAllowHint}</p>
          </div>
          <Switch
            id="setting-registration"
            checked={values.allowRegistration}
            disabled={disabled}
            onCheckedChange={(next) => onChange({ allowRegistration: next })}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="setting-registration-identifier">{content.registrationIdentifier}</Label>
          <Select
            value={values.registrationIdentifier}
            onValueChange={(v) => {
              if (v === "email" || v === "username") {
                onChange({ registrationIdentifier: v });
              }
            }}
            disabled={disabled}
          >
            <SelectTrigger id="setting-registration-identifier" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="email">{content.registrationIdentifierEmail}</SelectItem>
              <SelectItem value="username">{content.registrationIdentifierUsername}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-muted-foreground text-xs">{content.registrationIdentifierHint}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * 安全策略组独立表单（安全策略 + 人机验证 + 注册设置，本组保存）。
 *
 * @param props - 本组值、pending/dirty 状态、错误消息与回调
 * @returns 安全策略表单 JSX
 */
export function SecuritySettingsForm({
  values,
  disabled,
  pending,
  dirty,
  error,
  onSubmit,
  onChange,
}: SettingsGroupFormProps<SecurityGroupValues>) {
  return (
    <form
      onSubmit={onSubmit}
      noValidate
      data-testid="settings-form-security"
      className="flex flex-col gap-3"
    >
      <SecurityPolicyCard values={values} disabled={disabled} onChange={onChange} />
      <PasswordPolicyCard values={values} disabled={disabled} onChange={onChange} />
      <AccountLifecycleCard values={values} disabled={disabled} onChange={onChange} />
      <TwoFactorPolicyCard values={values} disabled={disabled} onChange={onChange} />
      <CaptchaCard values={values} disabled={disabled} onChange={onChange} />
      <RegistrationCard values={values} disabled={disabled} onChange={onChange} />
      <LoginMethodsCard values={values} disabled={disabled} onChange={onChange} />
      <SettingsFormFooter
        group="security"
        pending={pending}
        dirty={dirty}
        disabled={disabled}
        error={error}
      />
    </form>
  );
}
