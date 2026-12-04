import { z } from "zod";

/**
 * OAuth 提供方管理相关 Zod Schema
 *
 * 用于管理员在后台增删改 OAuth 提供方配置时的输入校验，
 * 以及登录页获取已启用提供方的返回类型。
 */

/** OAuth 类型枚举 */
export const OAuthProviderType = z.enum(["oidc", "oauth2"]).describe("OAuth 类型");

/** OAuth 提供方角色维度校验（create/契约共用）。 */
export function oauthProviderRoleIssues(data: {
  supportsRoles?: boolean | undefined;
  roleClaim?: string | undefined;
  defaultLocalRole?: string | undefined;
  uniqueFields?: string[] | undefined;
}): Array<{ message: string; path: Array<string | number> }> {
  const issues: Array<{ message: string; path: Array<string | number> }> = [];
  if ((!(data.supportsRoles ?? true) || data.roleClaim === "none") && !data.defaultLocalRole) {
    issues.push({
      message:
        "无角色源（supportsRoles=false 或 roleClaim=none）必须配置默认本地角色（defaultLocalRole）",
      path: ["defaultLocalRole"],
    });
  }
  if (data.uniqueFields?.length === 0) {
    issues.push({ message: "uniqueFields 至少选择一个", path: ["uniqueFields"] });
  }
  return issues;
}

/** 新建 OAuth 提供方 */
/** create 校验辅助（OCR-M1 复杂度收敛）：按类型补必填 URL 检查 */
function requireUrlForType(ctx: z.RefinementCtx, data: Record<string, unknown>): void {
  if (data.type === "oidc" && !data.discoveryUrl) {
    ctx.addIssue({
      code: "custom",
      message: "OIDC 类型必须提供 discoveryUrl",
      path: ["discoveryUrl"],
    });
  }
  if (data.type === "oauth2" && !data.authorizationUrl) {
    ctx.addIssue({
      code: "custom",
      message: "OAuth2 类型必须提供 authorizationUrl",
      path: ["authorizationUrl"],
    });
  }
  if (data.type === "oauth2" && !data.tokenUrl) {
    ctx.addIssue({
      code: "custom",
      message: "OAuth2 类型必须提供 tokenUrl",
      path: ["tokenUrl"],
    });
  }
}

export const CreateOAuthProviderSchema = z
  .object({
    providerId: z
      .string()
      .min(1)
      .max(50)
      .regex(/^[a-z0-9_-]+$/, "仅允许小写字母、数字、连字符和下划线")
      .describe("providerId（better-auth 中的 provider 标识）"),
    name: z.string().min(1).max(100).describe("显示名称"),
    type: OAuthProviderType,
    clientId: z.string().min(1).max(500).describe("OAuth Client ID"),
    clientSecret: z.string().max(2000).optional().describe("OAuth Client Secret（PKCE 场景可空）"),
    discoveryUrl: z.url().optional().describe("OIDC Discovery URL（oidc 类型必填）"),
    authorizationUrl: z.url().optional().describe("OAuth2 Authorization URL（oauth2 类型必填）"),
    tokenUrl: z.url().optional().describe("OAuth2 Token URL"),
    userinfoUrl: z.url().optional().describe("OAuth2 UserInfo URL"),
    scopes: z.array(z.string()).default(["openid", "profile", "email"]).describe("请求的 scopes"),
    pkce: z.boolean().default(true).describe("是否启用 PKCE"),
    icon: z.string().optional().describe("图标标识（lucide-react 图标名）"),
    sortOrder: z.number().int().default(0).describe("排序权重（越小越靠前）"),
    // v2.2：角色能力声明（显式必填——oidc 默认 true、oauth2 默认 false 由 UI 层提供默认值）
    supportsRoles: z.boolean().describe("是否支持角色 claim（必填显式声明）"),
    // v2.2.5：外部角色来源
    roleClaim: z.enum(["roles", "type", "none"]).default("roles").describe("外部角色来源"),
    defaultLocalRole: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("无角色源登录默认本地角色（supports_roles=false 时必填）"),
    uniqueFields: z
      .array(z.enum(["email", "id"]))
      .default(["email"])
      .describe("全局唯一字段（多选）"),
    duplicatePolicy: z.enum(["reject"]).default("reject").describe("冲突策略（MVP 仅 reject）"),
  })
  .superRefine((data, ctx) => {
    requireUrlForType(ctx, data);
    for (const issue of oauthProviderRoleIssues(data)) {
      ctx.addIssue({ code: "custom", ...issue });
    }
  });

/** 更新 OAuth 提供方 */
export const UpdateOAuthProviderSchema = z
  .object({
    name: z.string().min(1).max(100).optional().describe("显示名称"),
    type: OAuthProviderType.optional(),
    clientId: z.string().min(1).max(500).optional().describe("OAuth Client ID"),
    clientSecret: z.string().min(1).max(2000).optional().describe("OAuth Client Secret"),
    discoveryUrl: z.url().optional().describe("OIDC Discovery URL"),
    authorizationUrl: z.url().optional().describe("OAuth2 Authorization URL"),
    tokenUrl: z.url().optional().describe("OAuth2 Token URL"),
    userinfoUrl: z.url().optional().describe("OAuth2 UserInfo URL"),
    scopes: z.array(z.string()).optional().describe("请求的 scopes"),
    pkce: z.boolean().optional().describe("是否启用 PKCE"),
    enabled: z.boolean().optional().describe("是否启用"),
    icon: z.string().optional().describe("图标标识"),
    sortOrder: z.number().int().optional().describe("排序权重"),
    // v2.2：角色能力声明与唯一字段（部分更新）
    supportsRoles: z.boolean().optional().describe("是否支持角色 claim"),
    roleClaim: z.enum(["roles", "type", "none"]).optional().describe("外部角色来源"),
    defaultLocalRole: z.string().min(1).max(100).optional().describe("默认本地角色"),
    uniqueFields: z
      .array(z.enum(["email", "id"]))
      .optional()
      .describe("全局唯一字段"),
    duplicatePolicy: z.enum(["reject"]).optional().describe("冲突策略"),
  })
  .superRefine((data, ctx) => {
    if (data.type === "oidc" && data.discoveryUrl === "") {
      ctx.addIssue({
        code: "custom",
        message: "OIDC 类型的 discoveryUrl 不能为空",
        path: ["discoveryUrl"],
      });
    }
    if (data.type === "oauth2" && data.authorizationUrl === "") {
      ctx.addIssue({
        code: "custom",
        message: "OAuth2 类型的 authorizationUrl 不能为空",
        path: ["authorizationUrl"],
      });
    }
    // 注：defaultLocalRole 空串已由 min(1) 拒绝（此处无 dead branch）；
    // 合并配置校验在 action/procedure 层（validateRoleConfigUpdate/validateDecisionConfig）
    if (data.uniqueFields?.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "uniqueFields 至少选择一个",
        path: ["uniqueFields"],
      });
    }
  });

/** OAuth 提供方公开 DTO（供登录页使用，不含敏感字段） */
export const LoginProviderSchema = z.object({
  providerId: z.string().describe("providerId"),
  name: z.string().describe("显示名称"),
  icon: z.string().nullable().describe("图标标识"),
  sortOrder: z.number().describe("排序权重"),
});

export type LoginProviderDTO = z.infer<typeof LoginProviderSchema>;
