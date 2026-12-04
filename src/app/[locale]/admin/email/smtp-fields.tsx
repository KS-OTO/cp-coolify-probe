"use client";

import type { Dispatch, ReactNode, SetStateAction } from "react";

import type { useIntlayer } from "next-intlayer";

import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

export interface SmtpForm {
  name: string;
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
  replyTo: string;
}

/** 客户端必填校验错误（仅覆盖可回显文本字段） */
export interface SmtpFormErrors {
  name?: string;
  host?: string;
  username?: string;
  fromAddress?: string;
  fromName?: string;
}

export type EmailContent = ReturnType<typeof useIntlayer<"admin-email">>;
export type SetSmtpForm = Dispatch<SetStateAction<SmtpForm>>;

interface SmtpFieldsProps {
  form: SmtpForm;
  idPrefix: string;
  content: EmailContent;
  setForm: SetSmtpForm;
  includeTls?: boolean;
  passwordNotice?: ReactNode | undefined;
  /** 密码字段占位（编辑场景提示“已配置，留空不变”） */
  passwordPlaceholder?: string | undefined;
  /** 必填字段校验错误（name/host/username/fromAddress） */
  errors?: SmtpFormErrors | undefined;
}

/** 必填标记：红色星号 + 可访问说明 */
function RequiredMark({ label }: { label: string }) {
  return (
    <span aria-label={label} title={label} className="text-destructive">
      *
    </span>
  );
}

interface ConnectionTextFieldProps {
  id: string;
  label: string;
  requiredLabel?: string | undefined;
  value: string;
  error?: string | undefined;
  autoComplete?: string | undefined;
  type?: "text" | "email" | undefined;
  onChange: (value: string) => void;
}

/** 连接类必填文本字段（标签 + 必填标记 + 输入框 + 校验错误） */
function ConnectionTextField({
  id,
  label,
  requiredLabel,
  value,
  error,
  autoComplete,
  type = "text",
  onChange,
}: ConnectionTextFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>
        {label}
        {requiredLabel ? <RequiredMark label={requiredLabel} /> : null}
      </FieldLabel>
      <Input
        id={id}
        type={type}
        aria-required={requiredLabel ? "true" : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? <FieldError errors={[{ message: error }]} /> : null}
    </Field>
  );
}

interface FieldSectionProps extends SmtpFieldsProps {
  id: (field: string) => string;
  update: <K extends keyof SmtpForm>(key: K, value: SmtpForm[K]) => void;
}

function ConnectionFields({
  form,
  content,
  setForm,
  includeTls,
  id,
  update,
  errors,
}: FieldSectionProps) {
  const required = content.required;
  return (
    <>
      <ConnectionTextField
        id={id("name")}
        label={content.name}
        requiredLabel={required}
        value={form.name}
        error={errors?.name}
        onChange={(value) => update("name", value)}
      />
      <ConnectionTextField
        id={id("host")}
        label={content.host}
        requiredLabel={required}
        value={form.host}
        error={errors?.host}
        onChange={(value) => update("host", value)}
      />
      <Field>
        <FieldLabel htmlFor={id("port")}>{content.port}</FieldLabel>
        <Select
          value={String(form.port)}
          onValueChange={(value) => {
            const port = Number(value);
            setForm((current) => ({ ...current, port, secure: port === 465 }));
          }}
        >
          <SelectTrigger id={id("port")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {[25, 465, 587, 2525].map((port) => (
                <SelectItem key={port} value={String(port)}>
                  {port}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      {includeTls ? (
        <Field orientation="horizontal">
          <FieldLabel htmlFor={id("secure")}>{content.tls}</FieldLabel>
          <Switch id={id("secure")} checked={form.secure} disabled />
        </Field>
      ) : null}
      <ConnectionTextField
        id={id("user")}
        label={content.username}
        requiredLabel={required}
        value={form.username}
        autoComplete="username"
        error={errors?.username}
        onChange={(value) => update("username", value)}
      />
    </>
  );
}

/** 投递失败重试次数已迁移到「邮件网关」按路由配置。 */

function SenderFields({
  form,
  content,
  includeTls,
  passwordNotice,
  passwordPlaceholder,
  errors,
  id,
  update,
}: FieldSectionProps) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor={id("password")}>{content.password}</FieldLabel>
        <Input
          id={id("password")}
          type="password"
          autoComplete="new-password"
          placeholder={passwordPlaceholder}
          value={form.password}
          onChange={(event) => update("password", event.target.value)}
        />
        {passwordNotice ? <FieldDescription>{passwordNotice}</FieldDescription> : null}
      </Field>
      <ConnectionTextField
        id={id("from-address")}
        label={content.fromAddress}
        requiredLabel={content.required}
        type="email"
        value={form.fromAddress}
        error={errors?.fromAddress}
        onChange={(value) => update("fromAddress", value)}
      />
      <Field>
        <FieldLabel htmlFor={id("from-name")}>
          {content.fromName}
          <RequiredMark label={content.required} />
        </FieldLabel>
        <Input
          id={id("from-name")}
          aria-required="true"
          aria-invalid={errors?.fromName ? true : undefined}
          value={form.fromName}
          onChange={(event) => update("fromName", event.target.value)}
        />
        {errors?.fromName ? <FieldError errors={[{ message: errors.fromName }]} /> : null}
      </Field>
      <Field className={includeTls ? "sm:col-span-2" : undefined}>
        <FieldLabel htmlFor={id("reply-to")}>{content.replyTo}</FieldLabel>
        <Input
          id={id("reply-to")}
          type="email"
          value={form.replyTo}
          onChange={(event) => update("replyTo", event.target.value)}
        />
      </Field>
    </>
  );
}

/** 复用于新建与编辑流程的 SMTP 连接及发件人字段。 */
export function SmtpFields({
  form,
  idPrefix,
  content,
  setForm,
  includeTls = false,
  passwordNotice,
  passwordPlaceholder,
  errors,
}: SmtpFieldsProps) {
  const update = <K extends keyof SmtpForm>(key: K, value: SmtpForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };
  const id = (field: string) => `${idPrefix}${field}`;

  const sectionProps = {
    form,
    idPrefix,
    content,
    setForm,
    includeTls,
    passwordNotice,
    passwordPlaceholder,
    errors,
    id,
    update,
  };
  return (
    <FieldGroup>
      <div className="grid gap-4 sm:grid-cols-2">
        <ConnectionFields {...sectionProps} />
        <SenderFields {...sectionProps} />
      </div>
    </FieldGroup>
  );
}
