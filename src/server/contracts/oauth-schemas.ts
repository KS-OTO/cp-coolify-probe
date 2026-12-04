/**
 * OAuth 域 Schema 定义（W13-c 拆分：oauth.ts 超 500 行约束）。
 *
 * 全部 schema 供 oauth.ts contract 引用；id/examples 元数据（W4）随定义走。
 */
import { z } from "zod";

import { oauthProviderRoleIssues } from "@/schemas/oauth-provider";

/**
 * HTTPS 端点 URL 校验（L2 多角色审查：协议白名单 + host 小写化）。
 *
 * - 仅接受 https（OAuth 端点经浏览器重定向/服务端回调，明文 http 会泄露
 *   code/secret；生产 SSRF 面收窄——拒绝内网 http 端点）
 * - host 归一为小写（防 DNS 大小写混淆钓鱼变体）；路径保持原样
 */
export const httpsUrlSchema = z
  .url("必须是合法 URL")
  .refine((value) => /^https:\/\//i.test(value), "仅支持 https 协议")
  .transform((value) => {
    const url = new URL(value);
    url.hostname = url.hostname.toLowerCase();
    return url.toString();
  });

/** OAuth 提供方 DTO（列表/详情，secret 只写不回显） */
export const oauthProviderListItemSchema = z
  .object({
    id: z.string().describe("提供方 ID"),
    providerId: z.string().describe("提供方标识（better-auth provider，google/github/casdoor）"),
    name: z.string().describe("显示名"),
    type: z.enum(["oidc", "oauth2"]).describe("协议类型"),
    clientIdMasked: z.string().describe("客户端 ID（脱敏显示）"),
    enabled: z.boolean().describe("是否启用（决定登录页展示）"),
    sortOrder: z.number().int().nonnegative().describe("登录页按钮排序"),
    icon: z.string().nullable().describe("图标标识（lucide 图标名）"),
  })
  .meta({
    id: "OAuthProviderDetail",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        providerId: "casdoor",
        name: "Casdoor SSO",
        type: "oidc",
        clientIdMasked: "cp-p***",
        enabled: true,
        sortOrder: 1,
        icon: "shield",
      },
    ],
  });

/** 管理面全量配置详情（clientId 全量回填 + 角色能力判定；secret 仅掩码，编辑表单数据源） */
export const oauthProviderDetailSchema = z
  .object({
    id: z.string().describe("提供方 ID"),
    providerId: z.string().describe("提供方标识（better-auth provider，google/github/casdoor）"),
    name: z.string().describe("显示名"),
    type: z.enum(["oidc", "oauth2"]).describe("协议类型"),
    clientId: z.string().describe("客户端 ID（编辑表单全量回填）"),
    clientSecretMasked: z.string().describe("客户端密钥（脱敏显示，仅前 4 + 后 4 字符）"),
    discoveryUrl: z.string().nullable().describe("发现端点（OIDC Discovery）"),
    authorizationUrl: z.string().nullable().describe("授权端点（非 discovery 模式）"),
    tokenUrl: z.string().nullable().describe("令牌端点（非 discovery 模式）"),
    userinfoUrl: z.string().nullable().describe("用户信息端点（UserInfo，非 discovery 模式）"),
    scopes: z.array(z.string()).describe("请求的 scope 列表"),
    pkce: z.boolean().describe("是否启用 PKCE"),
    enabled: z.boolean().describe("是否启用"),
    icon: z.string().nullable().describe("图标标识"),
    sortOrder: z.number().int().nonnegative().describe("排序"),
    supportsRoles: z.boolean().describe("是否支持外部角色映射（角色规则页能力判定依据）"),
    defaultLocalRole: z.string().nullable().describe("默认本地角色（无角色源时必配）"),
    uniqueFields: z.array(z.string()).describe("用户唯一性判定字段（sub/email 等）"),
    duplicatePolicy: z.string().describe("重复账号处理策略"),
    roleClaim: z.enum(["roles", "type", "none"]).describe("角色来源 claim"),
    createdAt: z.iso.datetime().describe("创建时间"),
    updatedAt: z.iso.datetime().describe("更新时间"),
  })
  .meta({
    id: "OAuthProviderFullConfig",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        providerId: "casdoor",
        name: "Casdoor SSO",
        type: "oidc",
        clientId: "cp-panel",
        clientSecretMasked: "cp-s***t-3f",
        discoveryUrl: "https://auth.example.com/.well-known/openid-configuration",
        authorizationUrl: null,
        tokenUrl: null,
        userinfoUrl: null,
        scopes: ["openid", "profile", "email", "roles"],
        pkce: true,
        enabled: true,
        icon: "shield",
        sortOrder: 1,
        supportsRoles: true,
        defaultLocalRole: "normal-user",
        uniqueFields: ["sub"],
        duplicatePolicy: "bind",
        roleClaim: "roles",
        createdAt: "2026-01-15T08:30:00Z",
        updatedAt: "2026-06-01T12:00:00Z",
      },
    ],
  });

/** 公开提供方 DTO（登录页展示，仅 id/name/icon） */
export const oauthPublicProviderSchema = z
  .object({
    id: z.string().describe("提供方 ID"),
    name: z.string().describe("显示名"),
    icon: z.string().nullable().describe("图标标识（lucide 图标名）"),
  })
  .meta({
    id: "OAuthPublicProvider",
    examples: [{ id: "V1StGXR8_Z5jdHi6B-myT", name: "Casdoor SSO", icon: "shield" }],
  });

/** 创建/编辑共用的可选连接字段（端点、scope、PKCE、展示与排序）。 */
const oauthConnectionFields = {
  discoveryUrl: httpsUrlSchema
    .optional()
    .describe("发现端点（OIDC）")
    .meta({ examples: ["https://auth.example.com/.well-known/openid-configuration"] }),
  authorizationUrl: httpsUrlSchema
    .optional()
    .describe("授权端点（OAuth2）")
    .meta({ examples: ["https://auth.example.com/login/oauth/authorize"] }),
  tokenUrl: httpsUrlSchema
    .optional()
    .describe("令牌端点（OAuth2）")
    .meta({ examples: ["https://auth.example.com/api/token"] }),
  userinfoUrl: httpsUrlSchema
    .optional()
    .describe("用户信息端点（OAuth2）")
    .meta({ examples: ["https://auth.example.com/api/userinfo"] }),
  scopes: z
    .array(z.string())
    .optional()
    .describe("请求 scopes")
    .meta({ examples: [["openid", "profile", "email"]] }),
  pkce: z
    .boolean()
    .optional()
    .describe("是否启用 PKCE")
    .meta({ examples: [true] }),
  enabled: z
    .boolean()
    .optional()
    .describe("是否启用（决定登录页展示）")
    .meta({ examples: [true] }),
  icon: z
    .string()
    .optional()
    .describe("图标标识（lucide 图标名）")
    .meta({ examples: ["shield"] }),
  sortOrder: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("登录页按钮排序")
    .meta({ examples: [1] }),
};

/** 新建提供方入参 */
export const oauthCreateInputSchema = z
  .object({
    providerId: z
      .string()
      .min(1)
      .max(50)
      .describe("提供方标识（better-auth provider，google/github/casdoor）")
      .meta({ examples: ["casdoor"] }),
    name: z
      .string()
      .min(1)
      .max(100)
      .describe("显示名")
      .meta({ examples: ["Casdoor SSO"] }),
    type: z
      .enum(["oidc", "oauth2"])
      .describe("协议类型")
      .meta({ examples: ["oidc"] }),
    clientId: z
      .string()
      .min(1)
      .describe("客户端 ID")
      .meta({ examples: ["cp-panel"] }),
    clientSecret: z
      .string()
      .optional()
      .describe("客户端密钥（PKCE/public client 可留空；AES-256-GCM 加密存储，只写不回显）")
      .meta({ examples: ["sk-***"] }),
    ...oauthConnectionFields,
    // v2.2：角色能力声明（显式必填——oidc 默认 true、oauth2 默认 false 由 UI 层提供默认值）
    supportsRoles: z
      .boolean()
      .describe("是否支持角色 claim（必填显式声明）")
      .meta({ examples: [true] }),
    roleClaim: z
      .enum(["roles", "type", "none"])
      .default("roles")
      .describe("外部角色来源")
      .meta({ examples: ["roles"] }),
    defaultLocalRole: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("无角色源登录默认本地角色（supportsRoles=false 时必填，须在角色目录）")
      .meta({ examples: ["user"] }),
    uniqueFields: z
      .array(z.enum(["email", "id"]))
      .default(["email"])
      .describe("全局唯一字段（多选，MVP 无 username）")
      .meta({ examples: [["email"]] }),
    duplicatePolicy: z
      .enum(["reject"])
      .default("reject")
      .describe("冲突策略（MVP 仅 reject）")
      .meta({ examples: ["reject"] }),
  })
  .superRefine((data, ctx) => {
    for (const issue of oauthProviderRoleIssues(data)) {
      ctx.addIssue({ code: "custom", ...issue });
    }
  });

/** 编辑提供方入参（providerId 不可改；clientSecret 留空=不变） */
export const oauthUpdateInputSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .describe("提供方 ID")
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
    name: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("显示名")
      .meta({ examples: ["Casdoor SSO"] }),
    type: z
      .enum(["oidc", "oauth2"])
      .optional()
      .describe("协议类型")
      .meta({ examples: ["oidc"] }),
    clientId: z
      .string()
      .min(1)
      .optional()
      .describe("客户端 ID")
      .meta({ examples: ["cp-panel"] }),
    clientSecret: z
      .string()
      .optional()
      .describe("客户端密钥（留空=不变；AES-256-GCM 加密存储，只写不回显）")
      .meta({ examples: ["sk-***"] }),
    ...oauthConnectionFields,
    // v2.2：角色能力声明与唯一字段（部分更新；条件必填合并现有配置后在 procedure 层校验）
    supportsRoles: z
      .boolean()
      .optional()
      .describe("是否支持角色 claim")
      .meta({ examples: [true] }),
    roleClaim: z
      .enum(["roles", "type", "none"])
      .optional()
      .describe("外部角色来源")
      .meta({ examples: ["roles"] }),
    defaultLocalRole: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("默认本地角色（supportsRoles=false 时必填，须在角色目录）")
      .meta({ examples: ["user"] }),
    uniqueFields: z
      .array(z.enum(["email", "id"]))
      .optional()
      .describe("全局唯一字段（多选）")
      .meta({ examples: [["email"]] }),
    duplicatePolicy: z
      .enum(["reject"])
      .optional()
      .describe("冲突策略（MVP 仅 reject）")
      .meta({ examples: ["reject"] }),
  })
  .superRefine((data, ctx) => {
    if (!(data.supportsRoles ?? true) && data.defaultLocalRole === "") {
      ctx.addIssue({
        code: "custom",
        message: "supportsRoles=false 时 defaultLocalRole 不能为空",
        path: ["defaultLocalRole"],
      });
    }
    if (data.uniqueFields?.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "uniqueFields 至少选择一个",
        path: ["uniqueFields"],
      });
    }
  });

/** 启用/停用入参 */
export const oauthToggleInputSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("提供方 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  enabled: z
    .boolean()
    .describe("启用状态（true=启用，false=停用）")
    .meta({ examples: [true] }),
});

/** OAuth 角色规则 DTO（契约 §4.1） */
export const oauthRoleRuleSchema = z
  .object({
    id: z.string().describe("规则 ID"),
    providerId: z.string().describe("提供方 ID（OAuth provider_id）"),
    externalRole: z.string().describe("外部角色名"),
    access: z.enum(["allowed", "denied"]).describe("准入：allowed/denied"),
    mappedRole: z.string().describe("映射的本地角色名（角色目录精确匹配）"),
    note: z.string().nullable().describe("管理员备注"),
    createdAt: z.iso.datetime().describe("创建时间"),
    updatedAt: z.iso.datetime().describe("更新时间"),
  })
  .meta({
    id: "OAuthRoleRule",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        providerId: "casdoor",
        externalRole: "admins",
        access: "allowed",
        mappedRole: "admin",
        note: "外部管理员映射为本地 admin",
        createdAt: "2026-01-15T08:30:00Z",
        updatedAt: "2026-01-15T08:30:00Z",
      },
    ],
  });

/** 角色同步结果 DTO（契约 §4.1：sync 仅返回清单，不写规则） */
export const oauthSyncResultSchema = z
  .object({
    providerId: z.string().describe("提供方 ID（OAuth provider_id）"),
    discoveredRoles: z.array(z.string()).describe("该源已登录用户的外部角色快照（去重）"),
    configuredRoles: z.array(z.string()).describe("已配置规则的外部角色"),
    unconfiguredRoles: z.array(z.string()).describe("已发现但未配置规则的外部角色"),
  })
  .meta({
    id: "OAuthSyncResult",
    examples: [
      {
        providerId: "casdoor",
        discoveredRoles: ["admins", "users"],
        configuredRoles: ["admins"],
        unconfiguredRoles: ["users"],
      },
    ],
  });

/** OAuth 角色规则列表/同步入参（providerId 为路径参数） */
export const oauthRolesListInputSchema = z.object({
  providerId: z
    .string()
    .min(1)
    .describe("提供方 ID（OAuth provider_id；路径参数）")
    .meta({ examples: ["casdoor"] }),
});

/** OAuth 角色规则 upsert 入参（契约 §4.1：externalRole 1-100 trim；mappedRole 须在角色目录） */
export const oauthRoleRuleUpsertInputSchema = z.object({
  providerId: z
    .string()
    .min(1)
    .describe("提供方 ID（OAuth provider_id；路径参数）")
    .meta({ examples: ["casdoor"] }),
  externalRole: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("外部角色名（1-100，trim）")
    .meta({ examples: ["admins"] }),
  access: z
    .enum(["allowed", "denied"])
    .describe("准入：allowed/denied")
    .meta({ examples: ["allowed"] }),
  mappedRole: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("映射的本地角色名（须在角色目录，精确匹配）")
    .meta({ examples: ["admin"] }),
  note: z
    .string()
    .max(200)
    .optional()
    .describe("管理员备注")
    .meta({ examples: ["外部管理员映射为本地 admin"] }),
});

/** OAuth 角色规则删除入参（providerId/externalRole 均为路径参数） */
export const oauthRoleRuleDeleteInputSchema = z.object({
  providerId: z
    .string()
    .min(1)
    .describe("提供方 ID（OAuth provider_id；路径参数）")
    .meta({ examples: ["casdoor"] }),
  externalRole: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe("外部角色名（路径参数）")
    .meta({ examples: ["admins"] }),
});
