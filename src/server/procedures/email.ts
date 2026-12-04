/**
 * Email oRPC Procedure 实现（管理面：SMTP 服务 CRUD / 启停 / 测试发送）。
 *
 * DAL 采用 handler 内动态 import（沿用 users.ts / sms.ts 范式）：与 middlewares /
 * auth 配置一致的延迟加载，避免 procedure 模块与 DB 链静态耦合（测试友好）。
 *
 * 错误码约定：SMTP 投递失败统一抛 `CONFLICT`，`message` 携带稳定错误码
 * （如 SMTP_AUTH_FAILED）——管理端据此做三语文案映射，同时不透传供应商原文；
 * 停用服务的测试发送同样返回 CONFLICT，文案明确要求先启用（与 UI 禁用一致）。
 */
import { implement } from "@orpc/server";

import type { EmailProviderDTO, EmailProviderUpdateInput } from "@/data/email";
import type { Context } from "@/server/context";
import { emailContract } from "@/server/contracts/email";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** 允许上送的发送失败稳定码（其余异常统一塌缩为 EMAIL_OPERATION_FAILED） */
const SEND_ERROR_CODES: Readonly<Record<string, true>> = {
  EMAIL_CREDENTIAL_DECRYPT_FAILED: true,
  EMAIL_OPERATION_FAILED: true,
  EMAIL_PROVIDER_NOT_FOUND: true,
  RENDER_FAILED: true,
  SMTP_AUTH_FAILED: true,
  SMTP_CONNECT_FAILED: true,
  SMTP_DNS_FAILED: true,
  SMTP_RECIPIENT_REJECTED: true,
  SMTP_SEND_FAILED: true,
  SMTP_TLS_FAILED: true,
  TEMPLATE_NOT_FOUND: true,
  TEMPLATE_VARIABLES_INVALID: true,
};

/** 异常 → 稳定错误码（未命中白名单塌缩，绝不透传第三方原文） */
function toStableErrorCode(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  return SEND_ERROR_CODES[code] ? code : "EMAIL_OPERATION_FAILED";
}

/** 契约输出形状（Date → ISO 字符串） */
function toOutput(provider: EmailProviderDTO) {
  return {
    ...provider,
    createdAt: provider.createdAt.toISOString(),
    updatedAt: provider.updatedAt.toISOString(),
  };
}

/** 过滤 undefined 键（exactOptionalPropertyTypes 下不可显式下发 undefined） */
function toUpdateInput(input: Record<string, unknown>): EmailProviderUpdateInput {
  return Object.fromEntries(
    Object.entries(input).filter(([key, value]) => key !== "id" && value !== undefined),
  ) as EmailProviderUpdateInput;
}

/** DAL 稳定错误（EMAIL_PROVIDER_NOT_FOUND / CONFLICT）→ oRPC 错误 */
function toProviderError(error: unknown, conflictMessage: string): never {
  const code = error instanceof Error ? error.message : "";
  if (code === "EMAIL_PROVIDER_NOT_FOUND") {
    throw new errorFactories.NOT_FOUND({ message: "SMTP 服务不存在" });
  }
  if (code === "CONFLICT") {
    throw new errorFactories.CONFLICT({ message: conflictMessage });
  }
  throw error;
}

/** 路由/账号变更后重建认证实例并清可投递能力缓存（与 Server Action 对齐）。 */
async function invalidateEmailRouting(): Promise<void> {
  const [{ invalidateAuthInstanceCache }, { invalidateEmailDeliveryReadyCache }] =
    await Promise.all([
      import("@/lib/auth/instance-invalidate"),
      import("@/lib/auth/capabilities"),
    ]);
  invalidateAuthInstanceCache();
  invalidateEmailDeliveryReadyCache();
}

/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(emailContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * Email 契约实现。
 *
 * list/get 仅需 `system.view`；create/update/setActive/testSend/delete 需 `system.edit`。
 */
export const email = impl.router({
  list: proc.list.use(requirePermission()).handler(async () => {
    const { listEmailProviders } = await import("@/data/email");
    const items = await listEmailProviders();
    return { items: items.map(toOutput) };
  }),

  get: proc.get.use(requirePermission()).handler(async ({ input }) => {
    const { getEmailProvider } = await import("@/data/email");
    const provider = await getEmailProvider(input.id);
    if (!provider) throw new errorFactories.NOT_FOUND({ message: "SMTP 服务不存在" });
    return { provider: toOutput(provider) };
  }),

  create: proc.create.use(requirePermission()).handler(async ({ input }) => {
    const { createEmailProvider } = await import("@/data/email");
    const provider = await createEmailProvider({ ...input, replyTo: input.replyTo ?? null });
    await invalidateEmailRouting();
    return { provider: toOutput(provider) };
  }),

  update: proc.update.use(requirePermission()).handler(async ({ input }) => {
    const { updateEmailProvider } = await import("@/data/email");
    try {
      const provider = await updateEmailProvider(input.id, toUpdateInput(input));
      await invalidateEmailRouting();
      return { provider: toOutput(provider) };
    } catch (error) {
      return toProviderError(error, "服务配置冲突");
    }
  }),

  setActive: proc.setActive.use(requirePermission()).handler(async ({ input }) => {
    const { setActiveEmailProvider } = await import("@/data/email");
    try {
      await setActiveEmailProvider(input.id);
      await invalidateEmailRouting();
    } catch (error) {
      toProviderError(error, "服务配置冲突");
    }
    return { ok: true as const };
  }),

  testSend: proc.testSend.use(requirePermission()).handler(async ({ input, context }) => {
    const { checkSensitiveRateLimit } = await import("@/server/middlewares/rate-limit");
    await checkSensitiveRateLimit(context.ip, context.resHeaders);
    const { getEmailProvider, getEmailProviderConnection } = await import("@/data/email");
    const provider = await getEmailProvider(input.providerId);
    if (!provider) throw new errorFactories.NOT_FOUND({ message: "SMTP 服务不存在" });
    const connection = await getEmailProviderConnection(input.providerId).catch(
      (error: unknown) => {
        throw new errorFactories.CONFLICT({ message: toStableErrorCode(error) });
      },
    );
    if (!connection) throw new errorFactories.NOT_FOUND({ message: "SMTP 服务不存在" });
    const recipient = input.to ?? context.user?.email;
    if (!recipient) throw new errorFactories.VALIDATION_ERROR({ message: "缺少收件人邮箱" });

    // 测试邮件同样计入邮件网关日额度
    const { reserveTestQuota } = await import("@/lib/email/test-quota");
    const quota = await reserveTestQuota(input.providerId);
    if (!quota) {
      throw new errorFactories.CONFLICT({ message: "DAILY_QUOTA_EXHAUSTED" });
    }

    try {
      const [{ getSetting }, { renderEmailTemplate }, { sendSmtpMail }] = await Promise.all([
        import("@/data/system-settings"),
        import("@/lib/email/templates"),
        import("@/lib/email/smtp"),
      ]);
      const appName = (await getSetting("site.name")) ?? connection.fromName;
      const rendered = await renderEmailTemplate({
        scenario: "email_verification",
        recipient,
        appName,
        url: "https://example.invalid/email-test",
      });
      const info = await sendSmtpMail(
        {
          host: connection.host,
          port: connection.port,
          secure: connection.secure,
          username: connection.username,
          password: connection.password,
        },
        {
          fromAddress: connection.fromAddress,
          fromName: connection.fromName,
          replyTo: connection.replyTo,
          to: recipient,
          subject: `${appName} SMTP test`,
          html: rendered.html,
          text: rendered.text,
        },
      );
      // SMTP 已接受：额度确认失败不得把成功结果变成失败（过期预留按已发送记账）
      await quota.confirm().catch(() => {});
      return {
        ok: true as const,
        accepted: true as const,
        messageId: info.messageId || null,
      };
    } catch (error) {
      await quota.release().catch(() => {});
      throw new errorFactories.CONFLICT({ message: toStableErrorCode(error) });
    }
  }),

  delete: proc.delete.use(requirePermission()).handler(async ({ input }) => {
    const { deleteEmailProvider } = await import("@/data/email");
    try {
      await deleteEmailProvider(input.id);
      await invalidateEmailRouting();
    } catch (error) {
      toProviderError(error, "已接入邮件网关的 SMTP 服务须先在网关取消勾选");
    }
  }),
});
