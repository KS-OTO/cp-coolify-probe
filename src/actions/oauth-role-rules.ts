/**
 * 管理员 OAuth 角色规则 Server Actions — 薄壳（W13-c B1，契约 v2.2 §4.1）。
 *
 * 业务逻辑单源于 src/server/procedures/oauth.ts（oauth.roles*）：鉴权
 * （authMiddleware）、权限（rolesList=oauth.view，其余 oauth.edit）、provider
 * 存在性（NOT_FOUND 模糊）/ supportsRoles 能力拦截 / 角色目录精确匹配、
 * provider_id + external_role 幂等 upsert 与审计（auditWriteMiddleware）全部
 * 由 procedure 中间件链接管，本文件只做入参透传与 ORPCError → ActionResult
 * 错误码映射（本地校验的 VALIDATION_ERROR 与 ROLE_RULES_NOT_SUPPORTED 收敛为
 * 契约 BAD_REQUEST，与 REST 面语义一致）。
 *
 * 例外：adminDeleteOAuthRoleRule 为 keep-internal——UI 契约为规则 id，契约
 * rolesDelete 以 (providerId, externalRole) 路径参数寻址，而本批禁止改 data
 * 层/契约（无按 id 查询可完成 id → 寻址键映射），保留 DAL 直调 + requireAdmin
 * + recordAudit 现状。
 */
"use server";

import { deleteRule } from "@/data/oauth-role-rules";
import { serverClient } from "@/lib/api/orpc.server";
import { recordAudit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth/guards";
import { contractInput } from "@/lib/contract/input";

import { toActionResult, type ActionResult } from "./action-result";

/**
 * 管理员获取角色规则列表（薄壳：serverClient.oauth.rolesList）。
 *
 * provider 不存在 → NOT_FOUND（掩蔽用户错误，OCR-M1）由 procedure 接管；
 * 输出为契约规则 DTO（createdAt/updatedAt 收敛为 ISO 字符串，与页面
 * RoleRuleItem 类型一致）。
 *
 * @param providerId - OAuth 提供方 provider_id
 */
export async function adminListOAuthRoleRules(providerId: string): Promise<ActionResult> {
  try {
    const rules = await serverClient.oauth.rolesList({ providerId });
    return { ok: true, data: rules };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员新增/更新角色规则（薄壳：serverClient.oauth.rolesUpsert）。
 *
 * 入参透传（契约 oauthRoleRuleUpsertInputSchema：externalRole 1-100 trim、
 * note ≤200）；supportsRoles=false 拦截、映射角色目录校验、幂等 upsert 由
 * procedure 接管；sync 不自动写规则（红线 7）语义不受影响。
 *
 * @param input - 规则入参（providerId/externalRole/access/mappedRole/note?）
 */
export async function adminUpsertOAuthRoleRule(input: unknown): Promise<ActionResult> {
  try {
    const rule = await serverClient.oauth.rolesUpsert(
      contractInput<Parameters<typeof serverClient.oauth.rolesUpsert>[0]>(input),
    );
    return { ok: true, data: rule };
  } catch (e) {
    return toActionResult(e, "保存失败");
  }
}

/**
 * 管理员删除角色规则（keep-internal：W13-c 不迁移）。
 *
 * 契约 rolesDelete 以 (providerId, externalRole) 路径参数寻址，而 UI 契约为
 * 规则 id；本批禁止改 data 层/契约，无法完成 id → 寻址键映射，保留 DAL 直调 +
 * requireAdmin + recordAudit 现状（affected=0 → NOT_FOUND，避免假成功污染审计）。
 *
 * @param id - 规则 ID
 */
export async function adminDeleteOAuthRoleRule(id: string): Promise<ActionResult> {
  const authError = await requireAdmin();
  if (authError) return authError;
  if (!id || typeof id !== "string") {
    return { ok: false, error: { code: "VALIDATION_ERROR", message: "无效的规则 ID" } };
  }
  try {
    const affected = await deleteRule(id);
    if (affected === 0) {
      return { ok: false, error: { code: "NOT_FOUND", message: "规则不存在" } };
    }
    await recordAudit("DELETE", "oauth-role-rule", id, "删除 OAuth 角色规则");
    return { ok: true };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "删除失败" } };
  }
}

/**
 * 管理员同步第三方角色（薄壳：serverClient.oauth.rolesSync）。
 *
 * 只聚合已登录用户的外部角色快照并返回清单，不自动写规则（红线 7）；provider
 * 存在性校验由 procedure 接管。输出形状与页面 SyncResult 一致
 * （discoveredRoles/unconfiguredRoles 徽章消费）。
 *
 * @param providerId - OAuth 提供方 provider_id
 */
export async function adminSyncOAuthRoles(providerId: string): Promise<ActionResult> {
  try {
    const result = await serverClient.oauth.rolesSync({ providerId });
    return { ok: true, data: result };
  } catch (e) {
    return toActionResult(e, "同步失败");
  }
}
