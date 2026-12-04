import { isIP } from "node:net";

import { z } from "zod";

import { emailManagementSourceValues, emailScenarioKeyValues } from "@/lib/email/domain";
import { isValidTimeZone } from "@/lib/email/gateway-time";

const SMTP_PORTS = [25, 465, 587, 1025, 2525] as const;

/**
 * 是否为可公开解析的 DNS hostname（拒绝 IP / localhost / .local / 单标签）。
 *
 * @param host - 已归一化的 host
 * @returns 合法公开域名为 true
 */
function isPublicDomain(host: string): boolean {
  if (isIP(host) !== 0) return false;
  if (host === "localhost") return false;
  if (host.endsWith(".local")) return false;
  if (!host.includes(".")) return false;
  return host.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

/** 只允许可公开解析的 DNS hostname；IP、localhost、.local 和单标签在边界拒绝。 */
export const smtpHostnameSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .transform((host) => host.toLowerCase().replace(/\.$/, ""))
  .refine(isPublicDomain);

const smtpFields = {
  sourceId: z.enum(emailManagementSourceValues),
  name: z.string().trim().min(1).max(100),
  host: smtpHostnameSchema,
  port: z
    .number()
    .int()
    .refine((port): port is (typeof SMTP_PORTS)[number] =>
      SMTP_PORTS.some((value) => value === port),
    ),
  secure: z.boolean(),
  username: z.string().trim().min(1).max(320),
  fromAddress: z.email(),
  fromName: z.string().trim().min(1).max(100),
  replyTo: z.email().nullable().optional(),
  /** 投递失败重试次数（0=不重试；总尝试次数 = maxRetries + 1） */
  maxRetries: z.number().int().min(0).max(5),
};

const validTlsMode = (value: { port?: number | undefined; secure?: boolean | undefined }) => {
  if ((value.port === undefined) !== (value.secure === undefined)) return false;
  return value.port === undefined || (value.port === 465 ? value.secure : !value.secure);
};

export const createEmailProviderSchema = z
  .object({
    ...smtpFields,
    maxRetries: smtpFields.maxRetries.default(5),
    sourceId: smtpFields.sourceId,
    password: z.string().trim().min(1).max(1024),
  })
  .refine(validTlsMode);

export const updateEmailProviderSchema = z
  .object({
    sourceId: smtpFields.sourceId.optional(),
    name: smtpFields.name.optional(),
    host: smtpFields.host.optional(),
    port: smtpFields.port.optional(),
    secure: smtpFields.secure.optional(),
    username: smtpFields.username.optional(),
    password: z
      .string()
      .max(1024)
      .transform((value) => (value === "" ? undefined : value))
      .refine((value) => value === undefined || value.trim().length > 0)
      .optional(),
    fromAddress: smtpFields.fromAddress.optional(),
    fromName: smtpFields.fromName.optional(),
    replyTo: smtpFields.replyTo,
    maxRetries: smtpFields.maxRetries.optional(),
  })
  .refine(
    (value) => Object.values(value).some((field) => field !== undefined) || "password" in value,
  )
  .refine(validTlsMode);

export const verifyEmailProviderSchema = z
  .object({
    host: smtpFields.host,
    port: smtpFields.port,
    secure: smtpFields.secure,
    username: smtpFields.username,
    password: z.string().trim().min(1).max(1024),
  })
  .refine(validTlsMode);

export const emailProviderIdSchema = z.string().trim().min(1).max(128);
export const nullableEmailProviderIdSchema = emailProviderIdSchema.nullable();
export const emailManagementSourceSchema = z.enum(emailManagementSourceValues);
export const emailScenarioKeySchema = z.enum(emailScenarioKeyValues);
export const updateEmailScenarioSchema = z.object({
  scenarioKey: emailScenarioKeySchema,
  enabled: z.boolean(),
  activeTemplateId: emailProviderIdSchema,
});
/** 投递轨迹状态：outbox 事件状态 + SMTP 结果统一口径 */
export const emailTrailStatusValues = [
  "attention",
  "pending",
  "processing",
  "accepted",
  "failed",
  "dead",
] as const;

export const emailDeliveryLogQuerySchema = z.object({
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  status: z.enum(emailTrailStatusValues).optional(),
  scenario: z.enum(emailScenarioKeyValues).optional(),
  providerId: z.string().trim().min(1).max(128).optional(),
  keyword: z.string().trim().max(128).optional(),
  createdFrom: z.iso.datetime().optional(),
  createdTo: z.iso.datetime().optional(),
});

/** 网关路由项：勾选账号 + 优先级 + 日上限 + 切换前重试次数 */
const gatewayRouteSchema = z.object({
  providerId: emailProviderIdSchema,
  priority: z.number().int().min(1).max(100),
  dailyLimit: z.number().int().min(1).max(1_000_000),
  maxRetries: z.number().int().min(0).max(5),
});

/** 保存邮件网关（优先级/账号不可重复） */
export const saveEmailGatewaySchema = z
  .object({
    timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, "无效时区"),
    // 至少保留一条路由：空网关会使验证/重置密码等认证邮件全部不可投递
    routes: z.array(gatewayRouteSchema).min(1).max(100),
  })
  .superRefine((value, ctx) => {
    const priorities = new Set<number>();
    const providers = new Set<string>();
    value.routes.forEach((route, index) => {
      if (priorities.has(route.priority)) {
        ctx.addIssue({
          code: "custom",
          path: ["routes", index, "priority"],
          message: "PRIORITY_CONFLICT",
        });
      }
      priorities.add(route.priority);
      if (providers.has(route.providerId)) {
        ctx.addIssue({
          code: "custom",
          path: ["routes", index, "providerId"],
          message: "PROVIDER_DUPLICATED",
        });
      }
      providers.add(route.providerId);
    });
  });

/** 邮件时间线查询：优先按逻辑投递 (source, sourceId)，历史行可回退 logId */
export const emailTimelineQuerySchema = z.object({
  source: z.enum(["better_auth", "casdoor", "admin"]),
  sourceId: z.string().trim().min(1).max(128),
});
