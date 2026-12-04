/**
 * Organizations oRPC Contract（契约 §7.2.3）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** 组织详情 DTO */
export const organizationDetailSchema = z
  .object({
    id: z
      .string()
      .describe("组织 ID")
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
    name: z
      .string()
      .describe("组织名")
      .meta({ examples: ["华东大区"] }),
    slug: z
      .string()
      .describe("组织 slug（官方 organization.slug，用户侧组织路由用它拼 @slug 段）")
      .meta({ examples: ["华东大区"] }),
    description: z
      .string()
      .nullable()
      .describe("组织描述")
      .meta({ examples: ["华东区业务与运营组织"] }),
    parentId: z
      .string()
      .nullable()
      .describe("父组织 ID（顶层为 null）")
      .meta({ examples: [null] }),
    memberCount: z
      .number()
      .int()
      .nonnegative()
      .describe("成员数（冗余统计）")
      .meta({ examples: [12] }),
    createdAt: z.iso
      .datetime()
      .describe("创建时间")
      .meta({ examples: ["2026-01-15T08:30:00Z"] }),
    updatedAt: z.iso
      .datetime()
      .describe("更新时间")
      .meta({ examples: ["2026-01-15T08:30:00Z"] }),
  })
  .meta({ id: "OrganizationDetail" });

/** 组织树节点 DTO（递归） */
export const organizationTreeNodeSchema: z.ZodType<{
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
  memberCount: number;
  createdAt: string;
  children: unknown[];
}> = z.lazy(() =>
  z.object({
    id: z.string().describe("组织 ID"),
    name: z.string().describe("组织名"),
    description: z.string().nullable().describe("组织描述"),
    parentId: z.string().nullable().describe("父组织 ID（顶层为 null）"),
    memberCount: z.number().int().nonnegative().describe("成员数（冗余统计）"),
    createdAt: z.iso.datetime().describe("创建时间"),
    children: z.array(organizationTreeNodeSchema).describe("子组织列表"),
  }),
);

/** 组织成员 DTO */
export const organizationMemberSchema = z.object({
  id: z.string().describe("用户 ID"),
  memberId: z.string().describe("成员行 ID（官方 updateMemberRole 的 memberId）"),
  name: z.string().describe("显示名称"),
  email: z.string().nullable().describe("邮箱（可能为 null，OAuth 用户）"),
  role: z.string().describe("组织内角色（owner / admin / member）"),
});

/** 组织邀请 DTO */
export const organizationInvitationSchema = z.object({
  id: z.string().describe("邀请 ID"),
  email: z.string().describe("受邀邮箱"),
  role: z.string().describe("受邀组织内角色"),
  status: z
    .string()
    .describe("邀请状态（pending / accepted / rejected / canceled）")
    .meta({ examples: ["pending"] }),
  expiresAt: z.string().nullable().describe("过期时间（ISO；历史行为 null）"),
  createdAt: z.string().describe("创建时间（ISO）"),
});

/** 组织内可指派角色（官方 defaultRoles，dynamicAccessControl 未启用） */
export const organizationRoleSchema = z
  .enum(["owner", "admin", "member"])
  .describe("组织内角色")
  .meta({ id: "OrganizationRole" });

/** 新建组织入参 */
export const organizationCreateInputSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(100)
    .describe("组织名")
    .meta({ examples: ["华东大区"] }),
  description: z
    .string()
    .max(200)
    .optional()
    .describe("组织描述")
    .meta({ examples: ["华东区业务与运营组织"] }),
  parentId: z
    .string()
    .min(1)
    .optional()
    .describe("父组织 ID（留空=顶层）")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  initialAdminEmail: z
    .email()
    .optional()
    .describe(
      "可选「指定初始管理员」邮箱（裁决 9.1-2：缺省时操作者即 owner；指定时该用户以 admin 角色加入）",
    )
    .meta({ examples: ["admin@acme.test"] }),
});

/** 编辑组织入参 */
export const organizationUpdateInputSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("组织 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  name: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe("组织名")
    .meta({ examples: ["华南大区"] }),
  description: z
    .string()
    .max(200)
    .optional()
    .describe("组织描述")
    .meta({ examples: ["华南区业务与运营组织"] }),
  parentId: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe("父组织 ID（null=提升为顶层；缺省=不调整层级）")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
});

/** 组织成员定位入参（组织 ID + member 行 ID） */
export const organizationMemberParamSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("组织 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  memberId: z
    .string()
    .min(1)
    .describe("成员行 ID（organizationMemberSchema.memberId）")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
});

/** 添加组织成员入参（按邮箱定位已注册用户；官方 addMember 需 userId，服务端解析） */
export const organizationMemberAddInputSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("组织 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  email: z
    .email()
    .describe("已注册用户的邮箱")
    .meta({ examples: ["user@acme.test"] }),
  role: organizationRoleSchema.default("member"),
});

/** 修改成员组织内角色入参 */
export const organizationMemberRoleInputSchema = organizationMemberParamSchema.extend({
  role: organizationRoleSchema.describe("新角色"),
});

/** 邀请成员入参（resend=true 即「邀请重发」，官方 createInvitation 的 resend 语义） */
export const organizationInviteInputSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("组织 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  email: z
    .email()
    .describe("受邀邮箱（可以是尚未注册的用户）")
    .meta({ examples: ["newcomer@acme.test"] }),
  role: organizationRoleSchema.default("member"),
  resend: z.boolean().optional().describe("已存在待处理邀请时是否重发"),
});

/** 撤销邀请入参（组织 ID + 邀请 ID） */
export const organizationInvitationParamSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("组织 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
  invitationId: z
    .string()
    .min(1)
    .describe("邀请 ID")
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] }),
});

/** 组织写操作的通用成功输出（返回被操作的资源 ID） */
const organizationIdOutputSchema = z.object({ id: z.string().describe("已操作资源 ID") });

/** Organizations 契约集合 */
export const organizationsContract = {
  tree: oc
    .route({
      method: "GET",
      path: "/organizations/tree",
      summary: "组织树",
      description:
        "获取全量组织树（递归节点含子组织与成员统计）。权限：organizations.view。副作用：无（只读）。",
      successDescription: "组织树节点数组响应",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .output(z.array(organizationTreeNodeSchema).describe("组织树"))
    .errors(commonErrors),

  get: oc
    .route({
      method: "GET",
      path: "/organizations/{id}",
      summary: "组织详情",
      description:
        "按 ID 查询单个组织详情（含成员数冗余统计）。权限：organizations.view。副作用：无（只读）。约束：组织不存在时返回 404。",
      successDescription: "组织详情响应",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(organizationDetailSchema)
    .errors(commonErrors),

  create: oc
    .route({
      method: "POST",
      path: "/organizations",
      successStatus: 201,
      summary: "新建组织（官方 system action，自动写 owner 成员）",
      description:
        "创建新组织，可通过 parentId 挂载为某组织的子组织（留空为顶层）。实现为 better-auth organization 插件官方 `createOrganization`（无会话 + `body.userId` 的 system action）：**操作者自动成为 owner 成员**（裁决 9.1-2），可选 `initialAdminEmail` 追加一名 admin 成员；slug 由组织名派生并保证唯一。权限：organizations.create。副作用：写操作，经审计中间件落库。约束：父组织不存在时拒绝；组织名 1-100 字符。",
      successDescription: "新建组织详情响应",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationCreateInputSchema)
    .output(organizationDetailSchema)
    .errors(commonErrors),

  update: oc
    .route({
      method: "PATCH",
      path: "/organizations/{id}",
      summary: "编辑组织",
      description:
        "更新指定组织的名称、描述与上级组织（字段均可选，仅更新传入项；`parentId: null` 提升为顶层）。权限：organizations.edit。副作用：写操作，经审计中间件落库。约束：组织不存在或父组织不存在时返回 404；parentId 指向自身或自身后代时返回 409；父链损坏（成环）时返回 409 且不死循环；组织名 1-100 字符。",
      successDescription: "更新后组织详情响应",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationUpdateInputSchema)
    .output(organizationDetailSchema)
    .errors(commonErrors),

  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/organizations/{id}",
      summary: "删除组织（官方 deleteOrganization，级联清理成员与邀请）",
      description:
        "删除指定组织。实现为官方 `deleteOrganization`（成员/邀请由外键 CASCADE 清理，官方同时校验组织 RBAC）；删除后额外清理所有会话残留的 `active_organization_id`，避免幽灵组织（A-19）。权限：organizations.delete。副作用：写操作，经审计中间件落库。约束（fail-closed）：存在子组织或成员时返回 409，需先转移；组织不存在返回 404。",
      successDescription: "无响应体（204）",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .errors(commonErrors),

  members: oc
    .route({
      method: "GET",
      path: "/organizations/{id}/members",
      summary: "组织成员列表",
      description:
        "获取指定组织下的成员列表（用户 ID、名称、邮箱、组织内角色）。数据源为 better-auth organization 插件的 member 表。权限：organizations.view。副作用：无（只读）。约束：组织不存在时返回 404。",
      successDescription: "组织成员数组响应",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(z.array(organizationMemberSchema).describe("组织成员列表"))
    .errors(commonErrors),

  memberAdd: oc
    .route({
      method: "POST",
      path: "/organizations/{id}/members",
      successStatus: 201,
      summary: "添加组织成员（官方 addMember）",
      description:
        "把已注册用户直接加入组织（不经邀请）。实现为 better-auth organization 插件官方 `addMember` 端点（服务端 system action，自动写 member 行）。权限：organizations.create。副作用：写操作，经审计中间件落库；插件侧 member afterCreate hook 另记一条审计。约束：邮箱未注册 404；重复成员 409。",
      successDescription: "新成员",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationMemberAddInputSchema)
    .output(organizationMemberSchema.describe("新成员"))
    .errors(commonErrors),

  memberRemove: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/organizations/{id}/members/{memberId}",
      summary: "移除组织成员（官方 removeMember）",
      description:
        "按 member 行 ID 移除成员。实现为官方 `removeMember` 端点（不自写 SQL），官方负责最后 owner 保护与组织权限校验；平台 admin 非该组织成员时经一次性 impersonation 通道调用并立即吊销。权限：organizations.edit。副作用：写操作，经审计中间件落库。约束：组织/成员不存在 404；唯一 owner 409。",
      successDescription: "无响应体（204）",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationMemberParamSchema)
    .errors(commonErrors),

  memberRole: oc
    .route({
      method: "PATCH",
      path: "/organizations/{id}/members/{memberId}",
      summary: "修改成员组织内角色（官方 updateMemberRole）",
      description:
        "把成员角色改为 owner / admin / member 之一。实现为官方 `updateMemberRole` 端点。权限：organizations.edit。副作用：写操作，经审计中间件落库。约束：组织/成员不存在 404；官方角色不变量（最后 owner）不满足时 409。",
      successDescription: "已改角色成员 ID",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationMemberRoleInputSchema)
    .output(organizationIdOutputSchema)
    .errors(commonErrors),

  invitations: oc
    .route({
      method: "GET",
      path: "/organizations/{id}/invitations",
      summary: "组织邀请列表",
      description:
        "获取指定组织的邀请（含 pending / accepted / rejected / canceled），数据源为插件 invitation 表。权限：organizations.view。副作用：无（只读）。约束：组织不存在返回 404。",
      successDescription: "组织邀请数组响应",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(z.array(organizationInvitationSchema).describe("组织邀请列表"))
    .errors(commonErrors),

  invite: oc
    .route({
      method: "POST",
      path: "/organizations/{id}/invitations",
      successStatus: 201,
      summary: "邀请 / 重发邀请（官方 createInvitation）",
      description:
        "向邮箱发出组织邀请（官方 `createInvitation`，邮件经服务端 sendInvitationEmail 投递）；`resend=true` 时对已存在的待处理邀请重发。权限：organizations.edit。副作用：写操作（invitation 行 + 邮件 outbox），经审计中间件落库。约束：组织不存在 404；已存在的待处理邀请且未 resend → 409。",
      successDescription: "邀请行",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationInviteInputSchema)
    .output(organizationInvitationSchema.describe("邀请行"))
    .errors(commonErrors),

  invitationCancel: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/organizations/{id}/invitations/{invitationId}",
      summary: "撤销邀请（官方 cancelInvitation）",
      description:
        "按邀请 ID 撤销待处理邀请（官方 `cancelInvitation`）。权限：organizations.edit。副作用：写操作，经审计中间件落库。约束：组织不存在 404；邀请不存在 404。",
      successDescription: "无响应体（204）",
      tags: ["organizations"],
      spec: protectedSpec,
    })
    .input(organizationInvitationParamSchema)
    .errors(commonErrors),
};
