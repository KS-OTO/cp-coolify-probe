import "server-only";
import { createElement, type ReactElement } from "react";

import {
  ChangeEmailConfirmationEmail,
  DeleteAccountVerificationEmail,
  EmailChangedEmail,
  EmailVerificationEmail,
  MagicLinkEmail,
  NewDeviceEmail,
  OrganizationInvitationEmail,
  OtpEmail,
  PasswordChangedEmail,
  ResetPasswordEmail,
} from "@better-auth-ui/react/email";
import { render, toPlainText } from "@react-email/render";

import { AUTH_TOKEN_TTL_HOURS, AUTH_TOKEN_TTL_MINUTES } from "@/lib/auth/token-ttl";

import { requiredEmailTemplateVariables, type EmailScenarioKey } from "./domain";
import { getEmailLocalization, type EmailLocale } from "./localization";

export interface RenderEmailTemplateInput {
  scenario: EmailScenarioKey;
  recipient: string;
  appName: string;
  /** 渲染语言（已归一化；缺省按英文，由 service 传入管理端默认/用户偏好） */
  locale?: EmailLocale;
  /** 站点 Logo 绝对 URL（系统设置 site.logo），缺省不渲染 Logo 区 */
  logoURL?: string;
  url?: string;
  otp?: string;
  oldEmail?: string;
  newEmail?: string;
  timestamp?: Date | string;
  inviterName?: string;
  inviterEmail?: string;
  organizationName?: string;
  role?: string;
  ipAddress?: string;
  browser?: string;
  os?: string;
}

export class EmailTemplateVariablesError extends Error {
  constructor(readonly missing: readonly string[]) {
    super(`Missing required email template variables: ${missing.join(", ")}`);
    this.name = "EmailTemplateVariablesError";
  }
}

function assertRequiredTemplateVariables(input: RenderEmailTemplateInput): void {
  const missing = requiredEmailTemplateVariables[input.scenario].filter((key) => {
    const value = input[key as keyof RenderEmailTemplateInput];
    return typeof value === "string" ? value.trim().length === 0 : !(value instanceof Date);
  });
  if (missing.length > 0) throw new EmailTemplateVariablesError(missing);
}

function requireString(
  input: RenderEmailTemplateInput,
  key: keyof RenderEmailTemplateInput,
): string {
  const value = input[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new EmailTemplateVariablesError([key]);
  }
  return value;
}

function requireUrl(input: RenderEmailTemplateInput, key: keyof RenderEmailTemplateInput): string {
  const raw = requireString(input, key);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new EmailTemplateVariablesError([key]);
  }
  // 邮件链接只允许 https，拒绝 javascript:/data:/外链协议进入模板预览或收件箱。
  if (parsed.protocol !== "https:") throw new EmailTemplateVariablesError([key]);
  return raw;
}

function requireDate(input: RenderEmailTemplateInput, key: keyof RenderEmailTemplateInput): Date {
  const value = input[key];
  if (value instanceof Date) return value;
  // outbox 变量经 JSON 序列化后 Date 变为 ISO 字符串；worker 不恢复类型，
  // 这里统一解析，避免 password_changed / new_device 永久 TEMPLATE_VARIABLES_INVALID。
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  throw new EmailTemplateVariablesError([key]);
}

type TemplateBuilder = (input: RenderEmailTemplateInput) => ReactElement;

/**
 * 按场景 + 语言生成各模板共用的展示属性（Logo 与三语文案覆盖）。
 *
 * @param input - 渲染入参
 * @param scenario - 当前模板场景
 * @returns 可展开到 React Email 组件 props 的公共字段
 */
function commonTemplateProps(
  input: RenderEmailTemplateInput,
  scenario: EmailScenarioKey,
): { logoURL?: string; localization?: Record<string, string> } {
  const localization = getEmailLocalization(scenario, input.locale ?? "en");
  return {
    ...(input.logoURL ? { logoURL: input.logoURL } : {}),
    ...(localization ? { localization } : {}),
  };
}

// 固定模板白名单的穷举映射：每个场景只允许内置 React Email 组件，禁止动态组件或任意 HTML。
const TEMPLATE_BUILDERS = {
  email_verification: (input) =>
    createElement(EmailVerificationEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "email_verification"),
      url: requireUrl(input, "url"),
      expirationMinutes: AUTH_TOKEN_TTL_MINUTES.emailVerification,
    }),
  password_reset: (input) =>
    createElement(ResetPasswordEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "password_reset"),
      url: requireUrl(input, "url"),
      expirationMinutes: AUTH_TOKEN_TTL_MINUTES.passwordReset,
    }),
  change_email_confirmation: (input) =>
    createElement(ChangeEmailConfirmationEmail, {
      url: requireUrl(input, "url"),
      currentEmail: input.recipient,
      newEmail: requireString(input, "newEmail"),
      appName: input.appName,
      expirationMinutes: AUTH_TOKEN_TTL_MINUTES.emailVerification,
      poweredBy: false,
      ...commonTemplateProps(input, "change_email_confirmation"),
    }),
  delete_account_verification: (input) =>
    createElement(DeleteAccountVerificationEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "delete_account_verification"),
      url: requireUrl(input, "url"),
      expirationHours: AUTH_TOKEN_TTL_MINUTES.deleteAccount / 60,
    }),
  password_changed: (input) =>
    createElement(PasswordChangedEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "password_changed"),
      timestamp: requireDate(input, "timestamp").toISOString(),
      ...(input.url ? { secureAccountURL: input.url } : {}),
    }),
  email_changed: (input) =>
    createElement(EmailChangedEmail, {
      oldEmail: requireString(input, "oldEmail"),
      newEmail: requireString(input, "newEmail"),
      ...(input.url ? { revertURL: requireUrl(input, "url") } : {}),
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "email_changed"),
    }),
  magic_link: (input) =>
    createElement(MagicLinkEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "magic_link"),
      url: requireUrl(input, "url"),
      expirationMinutes: AUTH_TOKEN_TTL_MINUTES.magicLink,
    }),
  email_otp: (input) =>
    createElement(OtpEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "email_otp"),
      verificationCode: requireString(input, "otp"),
      // 正文「X 分钟后失效」与 emailOTP `expiresIn` 同源（token-ttl 单一事实源）
      expirationMinutes: AUTH_TOKEN_TTL_MINUTES.emailOtp,
    }),
  organization_invitation: (input) =>
    createElement(OrganizationInvitationEmail, {
      email: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "organization_invitation"),
      url: requireUrl(input, "url"),
      inviterName: input.inviterName ?? input.appName,
      inviterEmail: input.inviterEmail ?? "",
      organizationName: requireString(input, "organizationName"),
      expirationHours: AUTH_TOKEN_TTL_HOURS.organizationInvitation,
      ...(input.role ? { role: input.role } : {}),
    }),
  new_device: (input) =>
    createElement(NewDeviceEmail, {
      userEmail: input.recipient,
      appName: input.appName,
      poweredBy: false,
      ...commonTemplateProps(input, "new_device"),
      ...(input.url ? { secureAccountLink: requireUrl(input, "url") } : {}),
      deviceInfo: {
        ipAddress: requireString(input, "ipAddress"),
        browser: requireString(input, "browser"),
        os: requireString(input, "os"),
        timestamp: requireDate(input, "timestamp").toISOString(),
      },
    }),
} satisfies Record<EmailScenarioKey, TemplateBuilder>;

function buildTemplate(input: RenderEmailTemplateInput): ReactElement {
  const builder = (TEMPLATE_BUILDERS as Record<string, TemplateBuilder | undefined>)[
    input.scenario
  ];
  if (!builder) throw new Error(`Unsupported email template: ${input.scenario}`);
  return builder(input);
}

async function renderEmailNode(node: ReturnType<typeof buildTemplate>): Promise<string> {
  return render(node);
}

function assertSingleHtmlDocument(html: string): void {
  const declarations = html.match(/<!doctype\s+html/gi)?.length ?? 0;
  if (declarations !== 1) throw new Error("Email template must render exactly one HTML document");
}
/** 通过固定 Better Auth UI React Email 组件生成 HTML 与纯文本。 */
export async function renderEmailTemplate(
  input: RenderEmailTemplateInput,
): Promise<{ html: string; text: string }> {
  assertRequiredTemplateVariables(input);
  const html = await renderEmailNode(buildTemplate(input));
  assertSingleHtmlDocument(html);
  return { html, text: toPlainText(html) };
}
