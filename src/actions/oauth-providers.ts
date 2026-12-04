/**
 * 管理员 OAuth 提供方管理 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/oauth.ts：鉴权（authMiddleware）、
 * 权限（requirePermission：list=oauth.view，其余 oauth.edit）、校验（contract
 * input schema，含 https 端点白名单与条件必填）、角色目录校验、密钥 AES-256-GCM
 * 加密存储与审计（auditWriteMiddleware）全部由 procedure 中间件链接管，本文件
 * 只做：
 *
 * - 入参透传 / 形状映射（UI 旧入参 (id, input) → 契约 { id, ...input }）
 * - ORPCError → ActionResult 错误码映射（本地校验的 VALIDATION_ERROR 收敛为
 *   契约 BAD_REQUEST，与 REST 面语义一致）
 *
 * 启停开关沿用 adminUpdateOAuthProvider(id, { enabled })——契约 update 的
 * { enabled } 部分更新与 REST toggle 端点同 DAL 效果，无需分支。
 *
 * keep-internal（契约 DTO 刻意脱敏，无法承接 UI 全量读取，W13-c 不迁移）：
 * - adminListOAuthProviders：契约 list 输出为脱敏 DTO（clientId 掩码为
 *   clientIdMasked、不含端点/scopes/角色配置字段），而提供方管理页编辑表单
 *   需要全量 clientId 与判定配置回填（ProviderItem）；契约树无全量查询端点，
 *   本批禁止补契约 → 保留 DAL 直调 + requireAdmin 现状。
 * - adminGetOAuthProviderByProviderId：契约树无按 provider_id 查询端点，且角色
 *   规则页依赖返回值中的 supportsRoles 做能力判定（契约 DTO 不含该字段）→
 *   保留 DAL 直调 + requireAdmin 现状。
 */
"use server";

import { listOAuthProviders } from "@/data/oauth-providers";
import { serverClient } from "@/lib/api/orpc.server";
import { requireAdmin } from "@/lib/auth/guards";
import { contractInput } from "@/lib/contract/input";
import { asRecord } from "@/lib/json";

import { toActionResult, type ActionResult } from "./action-result";

/**
 * 管理员获取提供方列表（keep-internal：契约 DTO 为脱敏面，W13-c 不迁移）。
 *
 * 提供方管理页编辑表单需全量 clientId/端点/scopes/角色配置回填（ProviderItem），
 * 契约 list 输出（clientIdMasked 脱敏、无角色配置字段）无法承接；保留 DAL 直调 +
 * requireAdmin 现状，待契约补全量查询端点后再迁移。
 */
export async function adminListOAuthProviders(): Promise<ActionResult> {
  const authError = await requireAdmin();
  if (authError) return authError;

  try {
    const providers = await listOAuthProviders();
    return { ok: true, data: providers };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "查询失败" } };
  }
}

/**
 * 管理员按 provider_id 获取提供方（薄壳：serverClient.oauth.getByProviderId）。
 *
 * 契约输出为全量配置 DTO（clientId 全量 + supportsRoles 角色能力判定 +
 * clientSecretMasked），编辑表单回填与角色规则页能力判定均由本端点承接
 * （W13-c 收口，原 keep-internal 已迁移）。
 *
 * @param providerId - better-auth provider 标识（google/github/casdoor）
 */
export async function adminGetOAuthProviderByProviderId(providerId: string): Promise<ActionResult> {
  try {
    const provider = await serverClient.oauth.getByProviderId({ providerId });
    if (!provider) {
      return { ok: false, error: { code: "NOT_FOUND", message: "OAuth 提供方不存在" } };
    }
    return { ok: true, data: provider };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员新建提供方（薄壳：serverClient.oauth.create，入参透传）。
 *
 * 鉴权/权限（oauth.edit）、https 端点校验、条件必填（无角色源必须配置默认本地
 * 角色）、角色目录校验、clientSecret AES-256-GCM 加密存储、唯一约束 CONFLICT
 * 与审计均由 procedure 接管；PKCE/public client 可不传 clientSecret。
 * 返回契约脱敏 DTO（clientIdMasked，secret 只写不回显）。
 *
 * @param input - 创建入参（契约 oauthCreateInputSchema 校验）
 */
export async function adminCreateOAuthProvider(input: unknown): Promise<ActionResult> {
  try {
    const provider = await serverClient.oauth.create(
      contractInput<Parameters<typeof serverClient.oauth.create>[0]>(input),
    );
    return { ok: true, data: provider };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 管理员编辑提供方（薄壳：serverClient.oauth.update）。
 *
 * UI 旧入参 (id, input) → 契约 { id, ...input }；clientSecret 留空 = 不变、
 * providerId 不可改、角色联动配置合并校验与审计均由 procedure 接管。
 * 启停开关复用本壳（{ enabled } 部分更新，与 REST toggle 端点同 DAL 效果）。
 *
 * @param id - 提供方 ID
 * @param input - 更新入参（契约 oauthUpdateInputSchema 校验）
 */
export async function adminUpdateOAuthProvider(id: string, input: unknown): Promise<ActionResult> {
  try {
    const rest = { ...asRecord(input) };
    delete rest.id;
    const provider = await serverClient.oauth.update({ id, ...rest });
    return { ok: true, data: provider };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/**
 * 管理员删除提供方（薄壳：serverClient.oauth.delete）。
 *
 * 存在性校验（不存在 → NOT_FOUND）、权限与审计均由 procedure 接管（相对旧
 * 实现语义收紧：删除不存在的提供方不再假成功）。
 *
 * @param id - 提供方 ID
 */
export async function adminDeleteOAuthProvider(id: string): Promise<ActionResult> {
  try {
    await serverClient.oauth.delete({ id });
    return { ok: true };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}
