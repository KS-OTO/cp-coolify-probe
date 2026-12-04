/**
 * OAuth 附加字段写保护（`oauthRoles` 签名载荷）。
 *
 * `oauthRoles` 因 better-auth 1.7.14 的 provider-profile 解析限制必须是
 * `input:true`（input:false 会在 databaseHooks 之前被剥离，导致新用户准入判定
 * 永不执行）。代价是普通 update-user 端点也能携带该字段，因此所有写入路径
 * 必须只接受 HMAC 可验证的值。
 *
 * @remarks
 * 与 `oauth-hooks.ts` 拆分（文件 ≤500 行门）；共用 `oauth-signer` 的验签实现。
 */

/** 载荷形状校验（非空字符串） */
export function isSignedOAuthPayload(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/**
 * user.update.before：签名载荷字段的写保护。
 *
 * 仅可验证的 HMAC 载荷允许写入；其余从更新数据中移除（值为 `undefined` 时
 * 不处理，避免误删其他字段）。
 *
 * @param data - 待更新用户字段（原地修改）
 * @returns 清理后的同一对象
 */
export async function oauthUserUpdateBefore(
  data: Record<string, unknown>,
  _context: unknown,
): Promise<Record<string, unknown>> {
  const raw = data.oauthRoles;
  if (raw === undefined) return data;
  const { verifyOAuthRoles } = await import("./oauth-signer");
  const payload = isSignedOAuthPayload(raw) ? await verifyOAuthRoles(raw) : null;
  if (!payload) delete data.oauthRoles;
  return data;
}
