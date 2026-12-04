/**
 * 会话用户类型工具。
 *
 * better-auth 客户端 user 类型不含 server additionalFields（role），
 * 服务端类型也未必推断；统一经窄化读取，避免各处内联断言。
 */

/**
 * 从会话用户对象安全读取 role 字段。
 *
 * @param user - better-auth 会话用户（类型可能不含 role）
 * @returns 角色值；字段缺失/非字符串时返回 undefined
 */
export function getUserRole(user: unknown): string | undefined {
  if (user && typeof user === "object" && "role" in user) {
    const role = (user as { role?: unknown }).role;
    return typeof role === "string" ? role : undefined;
  }
  return undefined;
}

/**
 * 判断会话用户是否为 admin。
 *
 * @param user - 会话用户
 * @returns 是否为管理员
 */
export function isAdminUser(user: unknown): boolean {
  return getUserRole(user) === "admin";
}

/**
 * 从会话用户对象安全读取 banned 字段。
 *
 * @param user - better-auth 会话用户（类型可能不含 banned）
 * @returns 是否被禁用；字段缺失时返回 false
 */
export function getUserBanned(user: unknown): boolean {
  if (user && typeof user === "object" && "banned" in user) {
    const banned = (user as { banned?: unknown }).banned;
    return banned === true;
  }
  return false;
}
