"use server";

import {
  createEmailProvider,
  deleteEmailProvider,
  getEmailProviderConnection,
  setActiveEmailProvider,
  updateEmailProvider,
} from "@/data/email";
import { recordAudit } from "@/lib/audit";
import { verifySmtpConnection } from "@/lib/email/smtp";
import {
  createEmailProviderSchema,
  emailProviderIdSchema,
  nullableEmailProviderIdSchema,
  updateEmailProviderSchema,
  verifyEmailProviderSchema,
} from "@/schemas/email";

import { withAdmin } from "./email-guard";
import { invalid } from "./email-support";

/** 邮件服务变更后使认证实例失效（验证/改邮箱/2FA 邮件因子能力随投递面重建） */
export async function invalidateEmailAuthCapabilities(): Promise<void> {
  const { invalidateAuthInstanceCache } = await import("@/lib/auth/instance-invalidate");
  invalidateAuthInstanceCache();
}

/** 过滤未提供的字段，保持 PATCH 语义。 */
function toProviderUpdateInput(input: ReturnType<typeof updateEmailProviderSchema.parse>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

export async function adminCreateEmailProvider(input: unknown) {
  const parsed = createEmailProviderSchema.safeParse(input);
  if (!parsed.success) return invalid();
  const providerInput = { ...parsed.data, replyTo: parsed.data.replyTo ?? null };
  return withAdmin(
    async () => {
      const provider = await createEmailProvider(providerInput);
      await recordAudit("CREATE", "email-provider", provider.id, "创建 SMTP 服务");
      await invalidateEmailAuthCapabilities();
      return provider;
    },
    { sensitive: true },
  );
}

export async function adminUpdateEmailProvider(id: unknown, input: unknown) {
  const parsedId = emailProviderIdSchema.safeParse(id);
  const parsed = updateEmailProviderSchema.safeParse(input);
  if (!parsedId.success || !parsed.success) return invalid();
  return withAdmin(
    async () => {
      const provider = await updateEmailProvider(parsedId.data, toProviderUpdateInput(parsed.data));
      await recordAudit("UPDATE", "email-provider", parsedId.data, "更新 SMTP 服务");
      await invalidateEmailAuthCapabilities();
      return provider;
    },
    { sensitive: true },
  );
}

export async function adminSetActiveEmailProvider(id: unknown) {
  const parsed = nullableEmailProviderIdSchema.safeParse(id);
  if (!parsed.success) return invalid();
  return withAdmin(
    async () => {
      const provider = await setActiveEmailProvider(parsed.data);
      await recordAudit(
        parsed.data === null ? "DISABLE" : "ENABLE",
        "email-provider",
        parsed.data ?? undefined,
        parsed.data === null ? "停用 SMTP 服务" : "启用 SMTP 服务",
      );
      await invalidateEmailAuthCapabilities();
      return provider;
    },
    { sensitive: true },
  );
}

export async function adminDeleteEmailProvider(id: unknown) {
  const parsed = emailProviderIdSchema.safeParse(id);
  if (!parsed.success) return invalid();
  return withAdmin(
    async () => {
      await deleteEmailProvider(parsed.data);
      await recordAudit("DELETE", "email-provider", parsed.data, "删除 SMTP 服务");
      await invalidateEmailAuthCapabilities();
      return { deleted: true as const };
    },
    { sensitive: true },
  );
}

/** 检测未保存配置；DNS/认证/TLS 错误仅返回稳定错误码。 */
export async function adminVerifyEmailProvider(input: unknown) {
  const parsed = verifyEmailProviderSchema.safeParse(input);
  if (!parsed.success) return invalid();
  return withAdmin(
    async () => {
      await verifySmtpConnection(parsed.data);
      return { verified: true as const };
    },
    { sensitive: true },
  );
}

/** 检测已保存配置；密码在服务端读取并解密。 */
export async function adminVerifySavedEmailProvider(id: unknown) {
  const parsed = emailProviderIdSchema.safeParse(id);
  if (!parsed.success) return invalid();
  return withAdmin(
    async () => {
      const provider = await getEmailProviderConnection(parsed.data);
      if (!provider) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
      await verifySmtpConnection(provider);
      return { verified: true as const };
    },
    { sensitive: true },
  );
}
