"use server";

import { recordAudit } from "@/lib/audit";
import { saveEmailGatewaySchema } from "@/schemas/email";

import { withAdmin } from "./email-guard";
import { invalidateEmailAuthCapabilities } from "./email-provider-actions";
import { invalid } from "./email-support";

/** 判断 PG 唯一约束冲突（包含 Drizzle 包装的 cause 链） */
function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if ((current as { code?: unknown }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** 读取邮件网关配置、路由与今日用量。 */
export async function adminGetEmailGateway() {
  const { getEmailGatewaySettings, listEmailGatewayRoutes } = await import("@/data/email-gateway");
  return withAdmin(async () => {
    const [settings, routes] = await Promise.all([
      getEmailGatewaySettings(),
      listEmailGatewayRoutes(),
    ]);
    return { ...settings, routes };
  });
}

/** 保存邮件网关（整体替换路由；优先级重复返回 PRIORITY_CONFLICT）。 */
export async function adminSaveEmailGateway(input: unknown) {
  const parsed = saveEmailGatewaySchema.safeParse(input);
  if (!parsed.success) {
    const priorityConflict = parsed.error.issues.some(
      (issue) => issue.message === "PRIORITY_CONFLICT",
    );
    return priorityConflict
      ? { ok: false as const, error: { code: "PRIORITY_CONFLICT", message: "优先级不可重复" } }
      : invalid();
  }
  return withAdmin(
    async () => {
      const { saveEmailGateway } = await import("@/data/email-gateway");
      try {
        await saveEmailGateway(parsed.data);
      } catch (error) {
        if (isUniqueViolation(error)) throw new Error("PRIORITY_CONFLICT", { cause: error });
        throw error;
      }
      await recordAudit(
        "UPDATE",
        "email-gateway",
        undefined,
        `保存邮件网关：${parsed.data.routes.length} 个账号，时区 ${parsed.data.timezone}`,
      );
      // 勾选集合变化会改变“是否可投递”，立即清缓存
      await invalidateEmailAuthCapabilities();
      const { invalidateEmailDeliveryReadyCache } = await import("@/lib/auth/capabilities");
      invalidateEmailDeliveryReadyCache();
      return { saved: true as const };
    },
    { sensitive: true },
  );
}
