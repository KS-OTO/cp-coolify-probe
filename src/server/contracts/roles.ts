/**
 * Roles oRPC Contract（契约 §7.2.2）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** 角色 DTO */
export const roleListItemSchema = z
  .object({
    id: z
      .string()
      .meta({ id: "RoleId", examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("角色 ID"),
    name: z
      .string()
      .meta({ examples: ["editor"] })
      .describe("角色名（唯一）"),
    description: z
      .string()
      .meta({ examples: ["内容编辑角色，可管理用户与内容"] })
      .describe("角色描述"),
    permissions: z
      .array(z.string().meta({ examples: ["users.view"] }))
      .meta({ examples: [["users.view", "content.edit"]] })
      .describe("权限点数组（如 users.view）"),
    isBuiltin: z
      .boolean()
      .meta({ examples: [false] })
      .describe("预置角色标记（true=不可编辑/删除，仅可禁用）"),
    enabled: z
      .boolean()
      .meta({ examples: [true] })
      .describe("启用状态（false=该角色用户禁止登录）"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("创建时间"),
    updatedAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("更新时间"),
  })
  .meta({ id: "RoleDetail" });

/** 角色下用户 DTO */
export const roleUserSchema = z
  .object({
    id: z
      .string()
      .meta({ id: "RoleUserId", examples: ["U1StGXR8_Z5jdHi6B-myT"] })
      .describe("用户 ID"),
    name: z
      .string()
      .meta({ examples: ["张三"] })
      .describe("显示名称"),
    email: z
      .string()
      .nullable()
      .meta({ examples: ["zhang@example.com"] })
      .describe("邮箱（可能为 null，OAuth 用户）"),
    role: z
      .string()
      .meta({ examples: ["editor"] })
      .describe("角色（目录精确匹配，如 admin/normal-user/自定义）"),
  })
  .meta({ id: "RoleUser" });

/** 权限树节点 DTO（契约 §4.2） */
export const permissionTreeNodeSchema = z.object({
  key: z
    .string()
    .meta({ id: "PermissionTreeNode", examples: ["users.view"] })
    .describe("权限点 key（资源:动作，如 users.view）"),
  label: z
    .string()
    .meta({ examples: ["查看用户"] })
    .describe("权限点名称"),
  group: z
    .string()
    .meta({ examples: ["users"] })
    .describe("所属分组（资源前缀，如 users）"),
});

/** 权限树（契约 §4.2，27 项） */
export const permissionTreeSchema = z
  .array(permissionTreeNodeSchema)
  .describe("权限树（前端按 group 分组渲染）");

/** 新建角色入参 */
export const roleCreateInputSchema = z
  .object({
    name: z
      .string()
      .min(1)
      .max(50)
      .meta({ examples: ["editor"] })
      .describe("角色名（唯一）"),
    description: z
      .string()
      .max(200)
      .meta({ examples: ["内容编辑角色，可管理用户与内容"] })
      .describe("角色描述"),
    permissions: z
      .array(z.string().meta({ examples: ["users.view"] }))
      .default([])
      .meta({ examples: [["users.view", "content.edit"]] })
      .describe("权限点数组（默认空）"),
  })
  .meta({
    examples: [
      {
        name: "editor",
        description: "内容编辑角色，可管理用户与内容",
        permissions: ["users.view", "content.edit"],
      },
    ],
  });

/** 编辑角色入参 */
export const roleUpdateInputSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("角色 ID"),
    name: z
      .string()
      .min(1)
      .max(50)
      .meta({ examples: ["senior-editor"] })
      .optional()
      .describe("角色名（唯一）"),
    description: z
      .string()
      .max(200)
      .meta({ examples: ["高级编辑角色"] })
      .optional()
      .describe("角色描述"),
    permissions: z
      .array(z.string().meta({ examples: ["users.view"] }))
      .meta({ examples: [["users.view", "content.edit"]] })
      .optional()
      .describe("权限点数组"),
    enabled: z
      .boolean()
      .meta({ examples: [true] })
      .optional()
      .describe("启用状态（预置角色仅允许修改此项；admin 不可禁用）"),
  })
  .meta({
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        name: "senior-editor",
        permissions: ["users.view", "content.edit"],
      },
    ],
  });

/** 角色分页入参（管理台服务端分页） */
export const rolePageInputSchema = z
  .object({
    page: z.number().int().min(1).default(1).describe("页码（从 1 起）"),
    pageSize: z.number().int().min(1).max(100).default(20).describe("页大小（1~100，默认 20）"),
  })
  .meta({ id: "RolePageInput" });

/** 角色分页结果 */
export const rolePageSchema = z
  .object({
    items: z.array(roleListItemSchema).describe("当前页角色"),
    total: z.number().int().min(0).describe("过滤后角色总数"),
  })
  .meta({ id: "RolePage" });

/** Roles 契约集合 */
export const rolesContract = {
  list: oc
    .route({
      method: "GET",
      path: "/roles",
      summary: "角色列表（服务端分页）",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "分页查询角色列表。权限：roles.view。副作用：无（只读）。<约束：按创建时间升序、id 升序稳定排序；page 从 1 起，pageSize 1~100；返回当前页与总数。>",
      successDescription: "角色分页响应（items + total）",
    })
    .input(rolePageInputSchema)
    .output(rolePageSchema)
    .errors(commonErrors),

  options: oc
    .route({
      method: "GET",
      path: "/role-options",
      summary: "角色选项全集（下拉/选择器）",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "返回全部角色（不分页），供筛选器与角色选择场景使用。权限：roles.view。副作用：无（只读）。<约束：角色数有限（< 1000）；列表页请改用分页端点。>",
      successDescription: "全部角色（含权限点数组与预置标记）",
    })
    .output(z.array(roleListItemSchema).describe("全部角色"))
    .errors(commonErrors),

  get: oc
    .route({
      method: "GET",
      path: "/roles/{id}",
      summary: "角色详情（含权限点）",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "按 ID 查询单个角色的详情，含完整权限点数组。权限：roles.detail。副作用：无（只读）。<约束：角色不存在时返回 404。>",
      successDescription: "角色详情响应（含权限点数组、预置标记与启用状态）",
    })
    .input(idParamSchema)
    .output(roleListItemSchema)
    .errors(commonErrors),

  create: oc
    .route({
      method: "POST",
      path: "/roles",
      successStatus: 201,
      summary: "新建角色",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "创建一个新的自定义角色，可指定名称、描述与权限点集合。权限：roles.create。副作用：写操作，审计中间件落库。<约束：系统预置角色名保留不可用（409）；角色名归一化后查重（409）；非 admin 操作者仅可授予可授权权限子集。>",
      successDescription: "新建角色响应",
    })
    .input(roleCreateInputSchema)
    .output(roleListItemSchema)
    .errors(commonErrors),

  update: oc
    .route({
      method: "PATCH",
      path: "/roles/{id}",
      summary: "编辑角色（含权限树）",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "编辑指定角色的名称、描述、权限点与启用状态。权限：roles.edit。副作用：写操作，审计中间件落库。<约束：预置角色仅允许切换启用状态（403 BUILTIN_ROLE_LOCKED）；重命名经保留字/目录归一/重名校验；非 admin 操作者仅可授予可授权权限子集。>",
      successDescription: "编辑后的角色详情响应",
    })
    .input(roleUpdateInputSchema)
    .output(roleListItemSchema)
    .errors(commonErrors),

  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/roles/{id}",
      summary: "删除角色（有用户占用时拒绝）",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "删除指定的自定义角色。权限：roles.delete。副作用：写操作（物理删除），审计中间件落库。<约束：预置角色不可删除（403）；角色仍被用户/OAuth 映射/默认角色引用时拒绝（409 ROLE_IN_USE）。>",
      successDescription: "无响应体（204）",
    })
    .input(idParamSchema)
    .errors(commonErrors),

  users: oc
    .route({
      method: "GET",
      path: "/roles/{id}/users",
      summary: "角色下用户列表",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "查询归属指定角色的全部用户（按角色名目录精确匹配）。权限：roles.detail。副作用：无（只读）。<约束：角色不存在时返回 404；按创建时间排序，邮箱可为 null（OAuth 用户）。>",
      successDescription: "角色下用户列表响应",
    })
    .input(idParamSchema)
    .output(z.array(roleUserSchema).describe("角色下用户列表"))
    .errors(commonErrors),

  permissions: oc
    .route({
      method: "GET",
      path: "/roles/permissions-tree",
      summary: "权限树（前端渲染用）",
      tags: ["roles"],
      spec: protectedSpec,
      description:
        "获取系统全部 27 项权限点构成的树形结构，按资源分组排序，供前端角色编辑界面渲染。权限：roles.view。副作用：无（只读）。<约束：静态数据，无需入参。>",
      successDescription: "权限树响应（group 分组节点数组）",
    })
    .output(permissionTreeSchema)
    .errors(commonErrors),
};
