/**
 * OAuth Providers oRPC Contract（契约 §7.2.4）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema } from "@/server/schemas/common";

// W13-c 拆分（lint max-lines）：schema 定义迁至 ./oauth-schemas（ Barrel 再导出保持既有引用面）
import {
  oauthProviderListItemSchema,
  oauthProviderDetailSchema,
  oauthPublicProviderSchema,
  oauthCreateInputSchema,
  oauthUpdateInputSchema,
  oauthToggleInputSchema,
  oauthRoleRuleSchema,
  oauthSyncResultSchema,
  oauthRolesListInputSchema,
  oauthRoleRuleUpsertInputSchema,
  oauthRoleRuleDeleteInputSchema,
} from "./oauth-schemas";
import { protectedSpec, publicSpec } from "./security";

export * from "./oauth-schemas";

/** OAuth 契约集合 */
export const oauthContract = {
  list: oc
    .route({
      method: "GET",
      path: "/oauth/providers",
      summary: "提供方列表（secret 不回显）",
      description:
        "分页返回全部 OAuth 提供方列表。权限：oauth.view。副作用：无（只读）。约束：clientId 脱敏为前 4 字符加 ***，clientSecret 永不回显。",
      successDescription: "提供方列表响应",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .output(z.array(oauthProviderListItemSchema).describe("提供方列表"))
    .errors(commonErrors),

  // W13-c 收口（owner 指令）：编辑表单全量回填 + 角色规则页 supportsRoles 能力
  // 判定的数据源——此前 keep-internal 的缺口，现补契约单源。
  // 路径用 by-provider-id 显式业务键，避免与 /oauth/providers/{id}（记录 ID）
  // 的路径模板冲突。
  getByProviderId: oc
    .route({
      method: "GET",
      path: "/oauth/providers/by-provider-id/{providerId}",
      summary: "提供方详情（按 provider_id，全量配置回填）",
      description:
        "按 better-auth provider 标识查询提供方全量配置（clientId 全量、端点、scopes、角色能力判定 supportsRoles）。权限：oauth.view。副作用：无（只读）。约束：clientSecret 永不回显（仅掩码）；不存在 404。编辑表单与角色规则页依赖本端点。",
      successDescription: "提供方全量配置详情（secret 仅掩码）",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(
      z.object({
        providerId: z.string().min(1).describe("提供方标识（better-auth provider）"),
      }),
    )
    .output(oauthProviderDetailSchema)
    .errors(commonErrors),

  create: oc
    .route({
      method: "POST",
      path: "/oauth/providers",
      successStatus: 201,
      summary: "新建提供方",
      description:
        "创建一个新的 OAuth 提供方。权限：oauth.edit。副作用：写操作，审计日志落库。约束：仅支持 https 端点；supportsRoles=false 时必须指定默认本地角色，且取值须在角色目录内。",
      successDescription: "新建提供方响应（secret 不回显）",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthCreateInputSchema)
    .output(oauthProviderListItemSchema)
    .errors(commonErrors),

  update: oc
    .route({
      method: "PATCH",
      path: "/oauth/providers/{id}",
      summary: "编辑提供方（secret 留空=不变）",
      description:
        "更新指定 OAuth 提供方的基础信息与判定配置。权限：oauth.edit。副作用：写操作，审计日志落库。约束：providerId 不可修改；clientSecret 留空表示保持原值不变。",
      successDescription: "更新后的提供方响应",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthUpdateInputSchema)
    .output(oauthProviderListItemSchema)
    .errors(commonErrors),

  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/oauth/providers/{id}",
      summary: "删除提供方",
      description:
        "删除指定的 OAuth 提供方。权限：oauth.edit。副作用：写操作，审计日志落库。约束：提供方不存在时返回 404（模糊提示）。",
      successDescription: "无响应体（204）",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .errors(commonErrors),

  toggle: oc
    .route({
      method: "POST",
      path: "/oauth/providers/{id}/toggle",
      summary: "启用/停用提供方",
      description:
        "切换指定 OAuth 提供方的启用/停用状态。权限：oauth.edit。副作用：写操作，审计日志落库。约束：提供方不存在时返回 404（模糊提示）。",
      successDescription: "切换状态后的提供方响应",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthToggleInputSchema)
    .output(oauthProviderListItemSchema)
    .errors(commonErrors),

  publicList: oc
    .route({
      method: "GET",
      path: "/oauth/public-providers",
      summary: "登录页展示的启用提供方（公开）",
      description:
        "返回登录页展示的已启用 OAuth 提供方清单。无需认证，游客可访问（公开端点）。副作用：无（只读）。约束：仅暴露 id、name、icon 三个字段，不泄露任何凭证信息。",
      successDescription: "启用提供方列表响应（仅 id/name/icon）",
      tags: ["oauth"],
      spec: publicSpec,
    })
    .output(z.array(oauthPublicProviderSchema).describe("启用提供方列表（仅 id/name/icon）"))
    .errors(commonErrors),

  // ── v2.2：OAuth 角色规则（契约 §4.1） ──────────────────────────────

  rolesList: oc
    .route({
      method: "GET",
      path: "/oauth/roles/{providerId}",
      summary: "角色规则列表",
      description:
        "返回指定 OAuth 提供方的外部角色映射规则列表。权限：oauth.view。副作用：无（只读）。约束：提供方不存在时返回 404（模糊提示）。",
      successDescription: "角色规则列表响应",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthRolesListInputSchema)
    .output(z.array(oauthRoleRuleSchema).describe("规则列表"))
    .errors(commonErrors),

  rolesSync: oc
    .route({
      method: "POST",
      path: "/oauth/roles/{providerId}/sync",
      summary: "同步角色（聚合已登录用户外部角色快照，仅返回清单不写规则）",
      description:
        "聚合已登录用户在指定提供方下的外部角色快照并返回。权限：oauth.edit。副作用：无（只读，仅返回清单，不写入任何规则）。约束：提供方不存在时返回 404（模糊提示）。",
      successDescription: "角色同步结果响应（发现清单 + 现有规则）",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthRolesListInputSchema)
    .output(oauthSyncResultSchema)
    .errors(commonErrors),

  rolesUpsert: oc
    .route({
      method: "PUT",
      path: "/oauth/roles/{providerId}",
      summary: "新建/更新角色规则（provider_id + external_role 幂等）",
      description:
        "新建或更新外部角色到本地角色的映射规则。权限：oauth.edit。副作用：写操作，审计日志落库。约束：以 provider_id + external_role 幂等 upsert；externalRole 1-100 字符 trim；mappedRole 须在角色目录；非角色源（supports_roles=false）返回 400。",
      successDescription: "角色规则响应",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthRoleRuleUpsertInputSchema)
    .output(oauthRoleRuleSchema)
    .errors(commonErrors),

  rolesDelete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/oauth/roles/{providerId}/{externalRole}",
      summary: "删除角色规则",
      description:
        "删除指定提供方下的某条外部角色映射规则。权限：oauth.edit。副作用：写操作，审计日志落库。约束：规则不存在时返回 404（模糊提示）。",
      successDescription: "无响应体（204）",
      tags: ["oauth"],
      spec: protectedSpec,
    })
    .input(oauthRoleRuleDeleteInputSchema)
    .errors(commonErrors),
};
