"use server";

import { z } from "zod";

import {
  listEmailManagementSources,
  listEmailProviders,
  listEmailScenarios,
  listEmailTemplates,
  setActiveEmailManagementSource,
  updateEmailScenario,
} from "@/data/email";
import { listEmailDeliveryTrail } from "@/data/email-logs";
import { getSetting, updateSettings } from "@/data/system-settings";
import { recordAudit } from "@/lib/audit";
import {
  DEFAULT_EMAIL_LOCALE,
  EMAIL_LOCALE_VALUES,
  resolveEmailLocale,
} from "@/lib/email/localization";
import {
  emailDeliveryLogQuerySchema,
  emailManagementSourceSchema,
  emailProviderIdSchema,
  emailTimelineQuerySchema,
  updateEmailScenarioSchema,
} from "@/schemas/email";

import {
  adminGetEmailGateway as getGatewayAction,
  adminSaveEmailGateway as saveGatewayAction,
} from "./email-gateway-actions";
import { guardAdminAction, withAdmin } from "./email-guard";
import {
  adminCreateEmailProvider as createProviderAction,
  adminDeleteEmailProvider as deleteProviderAction,
  adminSetActiveEmailProvider as setActiveProviderAction,
  adminUpdateEmailProvider as updateProviderAction,
  adminVerifyEmailProvider as verifyDraftAction,
  adminVerifySavedEmailProvider as verifySavedAction,
} from "./email-provider-actions";
import { invalid } from "./email-support";
import { sendAdminTestEmail } from "./email-test-send";

// SMTP 账号动作委托到 email-provider-actions（"use server" 文件禁止再导出，只允许异步函数声明）
/** 新建 SMTP 账号 */
export async function adminCreateEmailProvider(input: unknown) {
  return createProviderAction(input);
}

/** 更新 SMTP 账号（密码留空表示不变） */
export async function adminUpdateEmailProvider(id: unknown, input: unknown) {
  return updateProviderAction(id, input);
}

/** 兼容入口：把账号接入网关（已废止的启用/停用语义） */
export async function adminSetActiveEmailProvider(id: unknown) {
  return setActiveProviderAction(id);
}

/** 删除 SMTP 账号 */
export async function adminDeleteEmailProvider(id: unknown) {
  return deleteProviderAction(id);
}

/** 校验未保存的表单配置 */
export async function adminVerifyEmailProvider(input: unknown) {
  return verifyDraftAction(input);
}

/** 校验已保存账号的连通性 */
export async function adminVerifySavedEmailProvider(id: unknown) {
  return verifySavedAction(id);
}

/** 读取邮件网关设置 */
export async function adminGetEmailGateway() {
  return getGatewayAction();
}

/** 保存邮件网关设置 */
export async function adminSaveEmailGateway(input: unknown) {
  return saveGatewayAction(input);
}

export async function adminListEmailManagementSources() {
  return withAdmin(listEmailManagementSources);
}

export async function adminSetActiveEmailManagementSource(input: unknown) {
  const parsed = emailManagementSourceSchema.safeParse(input);
  if (!parsed.success) return invalid();
  return withAdmin(() => setActiveEmailManagementSource(parsed.data), { sensitive: true });
}

export async function adminListEmailProviders() {
  return withAdmin(listEmailProviders);
}

export async function adminListEmailScenarios() {
  return withAdmin(listEmailScenarios);
}

export async function adminListEmailTemplates() {
  return withAdmin(listEmailTemplates);
}

/**
 * 读取默认邮件语言（三语模板的回落语言）。
 *
 * @returns 归一化后的受支持语言
 */
export async function adminGetEmailDefaultLocale() {
  return withAdmin(async () => ({
    locale: resolveEmailLocale(await getSetting("email.defaultLocale"), DEFAULT_EMAIL_LOCALE),
  }));
}

/**
 * 保存默认邮件语言。
 *
 * @param input - 语言标识（zh-CN / zh-HK / en）
 * @returns 已保存的语言
 */
export async function adminUpdateEmailDefaultLocale(input: unknown) {
  const parsed = z.enum(EMAIL_LOCALE_VALUES).safeParse(input);
  if (!parsed.success) return invalid();
  return withAdmin(async () => {
    await updateSettings({ "email.defaultLocale": parsed.data });
    await recordAudit(
      "UPDATE",
      "email-settings",
      "email.defaultLocale",
      `默认邮件语言:${parsed.data}`,
    );
    return { locale: parsed.data };
  });
}

export async function adminUpdateEmailScenario(input: unknown) {
  const parsed = updateEmailScenarioSchema.safeParse(input);
  if (!parsed.success) return invalid();
  return withAdmin(
    async () => {
      const scenario = await updateEmailScenario(parsed.data.scenarioKey, parsed.data);
      await recordAudit(
        "UPDATE",
        "email-scenario",
        parsed.data.scenarioKey,
        `更新邮件场景:${parsed.data.enabled ? "enabled" : "disabled"};template=${parsed.data.activeTemplateId}`,
      );
      return scenario;
    },
    { sensitive: true },
  );
}

/** 管理员测试邮件；使用已保存的 SMTP 服务，不改变网关路由。 */
export async function adminSendTestEmail(input: unknown) {
  const parsed = emailProviderIdSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const guard = await guardAdminAction({ sensitive: true });
  if (!guard.ok) return guard;
  return sendAdminTestEmail(parsed.data, guard.session.user.email);
}

export async function adminListEmailDeliveryLogs(input: unknown) {
  const parsed = emailDeliveryLogQuerySchema.safeParse(input);
  if (!parsed.success) return invalid();
  const query = {
    page: parsed.data.page,
    pageSize: parsed.data.pageSize,
    ...(parsed.data.status ? { status: parsed.data.status } : {}),
    ...(parsed.data.scenario ? { scenario: parsed.data.scenario } : {}),
    ...(parsed.data.providerId ? { providerId: parsed.data.providerId } : {}),
    ...(parsed.data.keyword ? { keyword: parsed.data.keyword } : {}),
    // 默认最近 7 天（产品设计：先回答“刚发生为什么没到”，不扫全表）
    createdFrom: new Date(parsed.data.createdFrom ?? Date.now() - 7 * 24 * 60 * 60 * 1000),
    ...(parsed.data.createdTo ? { createdTo: new Date(parsed.data.createdTo) } : {}),
  };
  return withAdmin(() => listEmailDeliveryTrail(query));
}

/** 读取一条逻辑投递的全部尝试（详情时间线）。 */
export async function adminGetEmailDeliveryTimeline(input: unknown) {
  const parsed = emailTimelineQuerySchema.safeParse(input);
  if (!parsed.success) return invalid();
  const { listEmailDeliveryAttempts } = await import("@/data/email-logs");
  return withAdmin(() => listEmailDeliveryAttempts(parsed.data.source, parsed.data.sourceId));
}
