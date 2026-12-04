/**
 * API Key 级联吊销出口（A-48；Phase 7 拆分以守住单文件行数门）。
 *
 * - 用户禁用/删除：用户级插件 Key 逐行走官方 `updateApiKey`（服务端调用）；
 *   「该用户签发的组织 Key」与 legacy 行按 DAL 批量失效；
 * - 组织删除：该组织全部组织级 Key 失效；
 * - 成员移出组织：该成员在该组织内签发的 Key 失效。
 *
 * @remarks `@/lib/auth` 与 `@/data/api-keys` 均在调用期动态装载——认证配置模块
 * 不得静态拉 DB 链（见 `api-key-server-plugin.ts` 文件头 @remarks）。
 */
import { asRecord } from "@/lib/json";

/** 官方 updateApiKey 入参（服务端调用形态，无请求上下文） */
interface UpdateApiKeyArgs {
  body: { keyId: string; userId: string; enabled: boolean };
}

/** 取官方 updateApiKey 端点（不可用时返回 null，调用方降级 DAL 路径） */
async function loadUpdateApiKeyEndpoint(): Promise<
  ((args: UpdateApiKeyArgs) => Promise<unknown>) | null
> {
  const { auth } = await import("@/lib/auth");
  const api = asRecord<{ updateApiKey?: (args: UpdateApiKeyArgs) => Promise<unknown> }>(auth.api);
  return api.updateApiKey ?? null;
}

/**
 * 吊销指定用户的全部 Key（A-48：用户禁用 / 删除级联入口）。
 *
 * @param userId - 用户 ID
 * @returns 被置为失效的 Key 行数（两表合计）
 */
export async function revokeApiKeysForUser(userId: string): Promise<number> {
  const { disablePluginApiKeys, listEnabledPluginApiKeyIds, revokeApiKeysByUser } =
    await import("@/data/api-keys");
  const [ids, updateApiKey] = await Promise.all([
    listEnabledPluginApiKeyIds(userId, "default"),
    loadUpdateApiKeyEndpoint(),
  ]);
  let revoked = 0;
  for (const keyId of ids) {
    if (!updateApiKey) break;
    try {
      await updateApiKey({ body: { keyId, userId, enabled: false } });
      revoked += 1;
    } catch (error) {
      // 级联不可因单行失败整体中断（归属人可能已被禁用，官方端点会拒绝）
      console.warn("[auth] api-key official revoke failed", { keyId, message: String(error) });
    }
  }
  const [organizationRevoked, legacyRevoked] = await Promise.all([
    disablePluginApiKeys({ configId: "organization", createdBy: userId }),
    revokeApiKeysByUser(userId),
  ]);
  return revoked + organizationRevoked + legacyRevoked;
}

/**
 * 吊销组织的全部 Key（A-48：组织删除级联；供 W5 组织钩子调用）。
 *
 * @param organizationId - 组织 ID
 * @returns 被置为失效的 Key 行数
 */
export async function revokeApiKeysForOrganization(organizationId: string): Promise<number> {
  const { disablePluginApiKeys } = await import("@/data/api-keys");
  return disablePluginApiKeys({ configId: "organization", referenceId: organizationId });
}

/**
 * 吊销某成员在组织内签发的 Key（A-48：成员移除级联；供 W5 组织钩子调用）。
 *
 * @param organizationId - 组织 ID
 * @param userId - 被移除成员的用户 ID
 * @returns 被置为失效的 Key 行数
 */
export async function revokeApiKeysForMemberRemoval(
  organizationId: string,
  userId: string,
): Promise<number> {
  const { disablePluginApiKeys } = await import("@/data/api-keys");
  return disablePluginApiKeys({
    configId: "organization",
    referenceId: organizationId,
    createdBy: userId,
  });
}
