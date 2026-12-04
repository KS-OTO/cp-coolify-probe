/**
 * API Keys oRPC Contract（契约 §7.2.6）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 * 安全红线：DTO 不含 keyHash、不含明文 Key；明文仅在创建时返回一次。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** API Key DTO（列表项，不含 keyHash 与明文） */
export const apiKeySchema = z
  .object({
    id: z.string().describe("密钥记录 ID"),
    name: z.string().describe("密钥名称"),
    prefix: z.string().describe("明文前缀（用于列表识别，非密钥本体）"),
    status: z.enum(["active", "revoked"]).describe("密钥状态"),
    createdVia: z
      .enum(["manual", "api"])
      .describe("创建来源（#137：manual=面板会话操作，api=REST 端点自助创建）"),
    lastUsedAt: z.iso.datetime().nullable().describe("最后使用时间"),
    expiresAt: z.iso.datetime().nullable().describe("过期时间（null=永不过期）"),
    createdAt: z.iso.datetime().describe("创建时间"),
    revokedAt: z.iso.datetime().nullable().describe("吊销时间"),
  })
  .meta({
    id: "ApiKeyItem",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        name: "CI 部署专用",
        prefix: "opb_zKx9",
        status: "active",
        lastUsedAt: "2026-01-15T08:30:00Z",
        expiresAt: "2026-12-31T23:59:59Z",
        createdAt: "2026-01-15T08:30:00Z",
        revokedAt: null,
      },
    ],
  });

/** Admin Key 归属人（default=Key 所有者；organization=metadata.createdBy 签发人） */
export const adminApiKeyOwnerSchema = z
  .object({
    id: z.string().describe("用户 ID"),
    name: z.string().describe("用户显示名（users.name）"),
    email: z.string().nullable().describe("用户邮箱（缺失回落 null）"),
  })
  .meta({ id: "AdminApiKeyOwner" });

/** Admin 全平台 API Key DTO（含归属类型、引用与归属人） */
export const adminApiKeySchema = apiKeySchema
  .extend({
    configId: z
      .enum(["default", "organization"])
      .describe("密钥归属类型：default=用户级；organization=组织级"),
    referenceId: z.string().describe("归属引用 ID（default=用户 ID；organization=组织 ID）"),
    createdBy: z
      .string()
      .nullable()
      .describe("官方插件 metadata.createdBy 记录的签发人（缺失为 null，展示层标「创建人未知」）"),
    organizationId: z.string().nullable().describe("组织 ID（仅 organization 配置）"),
    organizationName: z.string().nullable().describe("组织名称（组织缺失回落 null）"),
    owner: adminApiKeyOwnerSchema
      .nullable()
      .describe("归属人：default=referenceId 用户；organization=createdBy 用户（缺失为 null）"),
  })
  .meta({
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        name: "CI 部署专用",
        prefix: "opb_zKx9",
        status: "active",
        lastUsedAt: "2026-01-15T08:30:00Z",
        expiresAt: "2026-12-31T23:59:59Z",
        createdAt: "2026-01-15T08:30:00Z",
        revokedAt: null,
        configId: "organization",
        referenceId: "org_9Xb2c",
        createdBy: "Wf8sQpR2nT7vYbC1dZa9x",
        organizationId: "org_9Xb2c",
        organizationName: "华东研发中心",
        owner: {
          id: "Wf8sQpR2nT7vYbC1dZa9x",
          name: "张三",
          email: "zhangsan@example.com",
        },
      },
    ],
  });

/** 管理台 API Key 分页入参（页码 1 基、每页 1~100、搜索词 1~100） */
export const adminApiKeyPageInputSchema = z
  .object({
    page: z.number().int().min(1).default(1).describe("页码（1 基）"),
    pageSize: z.number().int().min(1).max(100).default(20).describe("每页条数（1~100）"),
    search: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe("搜索词（名称/前缀/归属者/创建人/组织名，大小写不敏感）"),
  })
  .meta({ id: "AdminApiKeyPageInput" });

/** 管理台 API Key 分页结果 */
export const adminApiKeyPageSchema = z
  .object({
    items: z.array(adminApiKeySchema).describe("当前页 Key 列表"),
    total: z.number().int().min(0).describe("过滤后总数（服务端计算）"),
    capped: z.boolean().describe("扫描窗口被截断（结果可能不完整，UI 提示缩小搜索范围）"),
  })
  .meta({ id: "AdminApiKeyPage" });

/** 创建 API Key 入参 */
export const apiKeyCreateInputSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(32)
    .describe("密钥名称（1~32 字符，与官方插件约束一致）")
    .meta({ examples: ["CI 部署专用"] }),
  expiresAt: z.iso
    .date()
    .optional()
    .describe("过期时间（ISO 日期，可选；不传=服务端默认 90 天）")
    .meta({ examples: ["2026-12-31"] }),
  configId: z
    .enum(["default", "organization"])
    .optional()
    .describe("密钥归属配置：default=用户级（默认）；organization 已冻结，传值返回 403")
    .meta({ examples: ["default"] }),
  organizationId: z
    .string()
    .min(1)
    .optional()
    .describe("组织 ID（已冻结；传值返回 403）")
    .meta({ examples: ["org_abc123"] }),
});

/** 「我的 API Key」列表排序字段（白名单：创建时间/名称） */
export const apiKeyListSortBySchema = z
  .enum(["createdAt", "name"])
  .default("createdAt")
  .describe("排序字段（createdAt=创建时间；name=Key 名称）")
  .meta({ examples: ["createdAt"] });

/** 「我的 API Key」列表排序方向 */
export const apiKeyListSortDirectionSchema = z
  .enum(["asc", "desc"])
  .default("desc")
  .describe("排序方向（缺省 desc=创建时间倒序）")
  .meta({ examples: ["desc"] });

/** 「我的 API Key」列表入参（排序可选；整体缺省时等价 createdAt desc） */
export const apiKeyListInputSchema = z
  .object({
    sortBy: apiKeyListSortBySchema,
    sortDirection: apiKeyListSortDirectionSchema,
  })
  .prefault({});

/** API Keys 契约集合 */
export const apiKeysContract = {
  list: oc
    .route({
      method: "GET",
      path: "/api-keys",
      summary: "我的 API Key 列表（仅本人）",
      description:
        "查询当前登录用户名下的全部 API Key（含已吊销记录）。权限：仅需登录，仅返回本人数据。副作用：无（只读）。约束：列表项不含 keyHash 与明文，仅含前缀用于识别；支持 `sortBy`（createdAt/name）与 `sortDirection`（asc/desc）排序，缺省创建时间倒序。",
      successDescription: "我的 API Key 数组响应",
      tags: ["api-keys"],
      spec: protectedSpec,
    })
    .input(apiKeyListInputSchema)
    .output(z.array(apiKeySchema).describe("我的 API Key 列表"))
    .errors(commonErrors),

  create: oc
    .route({
      method: "POST",
      path: "/api-keys",
      successStatus: 201,
      summary: "创建 API Key（明文仅此一次返回）",
      description:
        "为当前登录用户创建一个新的 API Key。权限：仅需登录。组织级 Key 已冻结，传入 organizationId 或 organization 配置统一返回 403。副作用：写操作，写入 API Key 记录并通过审计中间件落库。约束：名称 1-32 字符；有效期 90~365 天，不传=默认 90 天；明文 Key 仅在本次响应中返回一次，服务端只保存哈希，不可再次获取。",
      successDescription: "新建 Key 元数据与一次性明文响应",
      tags: ["api-keys"],
      spec: protectedSpec,
    })
    .input(apiKeyCreateInputSchema)
    .output(
      z
        .object({
          key: apiKeySchema.describe("新建的 API Key"),
          plaintext: z.string().describe("明文 API Key（仅此一次展示，复制即弃）"),
        })
        .meta({
          id: "ApiKeyCreated",
          examples: [
            {
              key: {
                id: "V1StGXR8_Z5jdHi6B-myT",
                name: "CI 部署专用",
                prefix: "opb_zKx9",
                status: "active",
                lastUsedAt: null,
                expiresAt: "2026-12-31T23:59:59Z",
                createdAt: "2026-01-15T08:30:00Z",
                revokedAt: null,
              },
              plaintext: "opb_zKx9...",
            },
          ],
        }),
    )
    .errors(commonErrors),

  revoke: oc
    .route({
      method: "POST",
      path: "/api-keys/{id}/revoke",
      summary: "吊销 API Key",
      description:
        "吊销指定的 API Key，使其立即失效。权限：本人可操作；拥有 `api-keys.revoke` 权限点的用户可吊销任意 Key（本人/权限双路径）。副作用：写操作，更新状态并记录吊销时间，经审计中间件落库。约束：他人或不存在的 Key 统一返回 404 模糊响应（不泄露存在性）；已吊销的 Key 再次吊销同样 404。",
      successDescription: "已吊销 Key 的 ID 与吊销确认",
      tags: ["api-keys"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(
      z
        .object({
          id: z.string().describe("已吊销 Key 的 ID"),
          revoked: z.literal(true).describe("是否已吊销"),
        })
        .meta({
          examples: [{ id: "V1StGXR8_Z5jdHi6B-myT", revoked: true }],
        }),
    )
    .errors(commonErrors),

  /** #135：删除已吊销的 API Key（物理移除；active 须先吊销） */
  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/api-keys/{id}",
      summary: "删除已吊销的 API Key",
      description:
        "物理删除一条**已吊销**的 API Key 记录（active Key 不可直接删除，须先吊销以保留显式失效语义与审计）。权限：本人可删除；拥有 `api-keys.revoke` 权限点的用户可删除任意已吊销 Key（本人/权限双路径）。副作用：写操作，经审计中间件落库。约束：非本人、未吊销或不存在的 Key 统一 404 模糊响应（不泄露存在性）。",
      successDescription: "无响应体（204）",
      tags: ["api-keys"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .errors(commonErrors),

  adminList: oc
    .route({
      method: "GET",
      path: "/api-keys/admin",
      summary: "全平台 API Key 列表（admin）",
      description:
        "分页查询全平台 API Key，每项附归属类型（default=用户级 / organization=组织级）、referenceId、metadata.createdBy、组织名与归属人。数据源合并 better-auth api-key 插件的 apikey 表与历史自建 api_keys 表（Bearer 兼容通道）。权限：`api-keys.view`。副作用：无（只读）。约束：创建时间倒序（同时间戳按 id 倒序稳定排序）；搜索与分页均在服务端完成，扫描窗口 500 行/表，超出时 `capped=true`；DTO 不含 keyHash 与明文。",
      successDescription: "分页后的 API Key 列表（含总数与截断标记）",
      tags: ["api-keys"],
      spec: protectedSpec,
    })
    .input(adminApiKeyPageInputSchema)
    .output(adminApiKeyPageSchema.describe("全平台 API Key 分页结果"))
    .errors(commonErrors),
};
