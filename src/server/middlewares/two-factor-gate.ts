import { getOpenAPIMeta } from "@orpc/openapi";
/**
 * oRPC 强制 2FA 门禁（authMiddleware 调用）。
 *
 * 策略开启且用户未绑定时，除资料/设置读取（/profile）外一律 403；
 * 页面层另由 dashboard/admin 布局重定向到安全设置。
 */
import { ORPCError } from "@orpc/server";

import { contractInput } from "@/lib/contract/input";

/**
 * 校验当前会话是否满足强制 2FA 策略。
 *
 * @param userId - 当前会话用户
 * @param procedure - 当前 oRPC procedure（读取 OpenAPI path）
 */
export async function assertTwoFactorEnrollment(userId: string, procedure: unknown): Promise<void> {
  const { isTwoFactorEnrollmentAllowedPath, isTwoFactorRequired, isUserTwoFactorEnabled } =
    await import("@/lib/auth/two-factor-policy");
  if (!(await isTwoFactorRequired())) return;
  let path = "";
  if (procedure && typeof procedure === "object") {
    try {
      path =
        getOpenAPIMeta(contractInput<Parameters<typeof getOpenAPIMeta>[0]>(procedure))?.path ?? "";
    } catch {
      // 临时 procedure / 测试桩无 OpenAPI 元数据 → 按非豁免路径处理。
    }
  }
  if (isTwoFactorEnrollmentAllowedPath(path)) return;
  if (await isUserTwoFactorEnabled(userId)) return;
  throw new ORPCError("FORBIDDEN", { message: "请先启用两步验证" });
}
