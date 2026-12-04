/**
 * 账号通道主体 → 本地用户 ID。
 *
 * 身份收敛后，APP JWT 的 `sub` 即 `users.id`；不再有 Casdoor
 * `sub → app_accounts` 映射，也不需要 issuer 环境变量。
 */
import type { AppAuthContext } from "../rule-data/app-auth";

/**
 * 解析账号会话对应的本地用户 ID。
 *
 * @param app - 账号通道主体
 * @returns 本地用户 ID（`users.id`）
 */
export function resolveAccountId(app: AppAuthContext): string {
  return app.userId;
}
