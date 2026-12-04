/**
 * SMS oRPC Procedure 实现（Phase 5）。
 *
 * DAL 采用 handler 内动态 import（沿用 users.ts / system.ts 范式）：与 middlewares /
 * auth 配置一致的延迟加载，避免 procedure 模块与 DB 链静态耦合（测试友好）。
 *
 * 错误码约定：短信投递失败统一抛 `CONFLICT`，`message` 携带 `SmsDeliveryError.code`
 * （如 SMS_PROVIDER_REJECTED）——管理端据此做三语文案映射，同时不透传供应商原文。
 */
import { implement } from "@orpc/server";

import type { SmsProviderDTO } from "@/lib/sms/providers";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { smsContract } from "@/server/contracts/sms";
import { errorFactories } from "@/server/errors";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** 契约输出形状（Date → ISO 字符串） */
function toOutput(provider: SmsProviderDTO) {
  return {
    ...provider,
    createdAt: provider.createdAt.toISOString(),
    updatedAt: provider.updatedAt.toISOString(),
  };
}

/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(smsContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * SMS 契约实现。
 *
 * list/get 仅需 `system.view`；create/update/setActive/testSend 需 `system.edit`。
 */
export const sms = impl.router({
  list: proc.list.use(requirePermission()).handler(async () => {
    const { listSmsProviders } = await import("@/lib/sms/providers");
    const items = await listSmsProviders();
    return { items: items.map(toOutput) };
  }),

  get: proc.get.use(requirePermission()).handler(async ({ input }) => {
    const { getSmsProvider } = await import("@/lib/sms/providers");
    const provider = await getSmsProvider(input.id);
    if (!provider) throw new errorFactories.NOT_FOUND({ message: "短信通道不存在" });
    return { provider: toOutput(provider) };
  }),

  create: proc.create.use(requirePermission()).handler(async ({ input }) => {
    const { createSmsProvider } = await import("@/lib/sms/providers");
    const provider = await createSmsProvider({
      name: input.name,
      endpoint: input.endpoint,
      method: input.method,
      accessKeyId: input.accessKeyId,
      secret: input.secret,
      signName: input.signName,
      templateCode: input.templateCode,
      scenario: input.scenario,
      priority: input.priority,
    });
    return { provider: toOutput(provider) };
  }),

  update: proc.update.use(requirePermission()).handler(async ({ input }) => {
    const { updateSmsProvider } = await import("@/lib/sms/providers");
    const { endpoint, method, secret, ...rest } = input;
    const provider = await updateSmsProvider(input.id, {
      ...rest,
      ...(endpoint ? { endpoint } : {}),
      ...(method ? { method } : {}),
      ...(secret ? { secret } : {}),
    });
    return { provider: toOutput(provider) };
  }),

  setActive: proc.setActive.use(requirePermission()).handler(async ({ input }) => {
    const { setActiveSmsProvider } = await import("@/lib/sms/providers");
    await setActiveSmsProvider(input.id);
    return { ok: true as const };
  }),

  testSend: proc.testSend.use(requirePermission()).handler(async ({ input, context }) => {
    const { checkSensitiveRateLimit } = await import("@/server/middlewares/rate-limit");
    await checkSensitiveRateLimit(context.ip, context.resHeaders);
    const [{ getSmsProvider }, { sendTestSms }, { SmsDeliveryError }] = await Promise.all([
      import("@/lib/sms/providers"),
      import("@/lib/sms/service"),
      import("@/lib/sms/domain"),
    ]);
    const provider = await getSmsProvider(input.providerId);
    if (!provider) throw new errorFactories.NOT_FOUND({ message: "短信通道不存在" });

    try {
      // 测试发送按 ID 直接使用该通道（不要求已启用，也不改动生效配置）
      const result = await sendTestSms({
        providerId: input.providerId,
        phoneNumber: input.phoneNumber,
        scenario: input.scenario,
      });
      return { ok: true as const, requestId: result.requestId };
    } catch (error) {
      if (error instanceof SmsDeliveryError) {
        throw new errorFactories.CONFLICT({ message: error.code });
      }
      throw error;
    }
  }),

  delete: proc.delete.use(requirePermission()).handler(async ({ input }) => {
    const { deleteSmsProvider } = await import("@/lib/sms/providers");
    try {
      await deleteSmsProvider(input.id);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "SMS_PROVIDER_NOT_FOUND") {
        throw new errorFactories.NOT_FOUND({ message: "短信通道不存在" });
      }
      if (code === "CONFLICT") {
        throw new errorFactories.CONFLICT({ message: "生效中的短信通道须先停用后再删除" });
      }
      throw error;
    }
  }),
});
