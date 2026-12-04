import { z } from "zod";

import { PaginationSchema } from "./common";

/**
 * 后台管理相关 Zod Schema
 *
 * 管理员操作用户、角色时的输入校验。
 */

/** 修改用户角色（v2.2：支持预置 + 自定义角色名；目录白名单校验在服务层 assertRoleName） */
export const UpdateUserRoleSchema = z.object({
  userId: z.string().min(1).describe("用户 ID"),
  role: z.string().min(1).max(100).describe("目标角色（角色目录精确匹配）"),
});

/** 启用/禁用用户（内部映射到 banned 字段） */
export const ToggleUserStatusSchema = z.object({
  userId: z.string().min(1).describe("用户 ID"),
  disabled: z.boolean().describe("是否禁用"),
  reason: z.string().optional().describe("禁用原因"),
});

/** 用户列表查询参数（v2.2：role 多值支持自定义角色） */
export const ListUsersQuerySchema = PaginationSchema.extend({
  search: z.string().optional().describe("搜索关键词（匹配邮箱/用户名）"),
  role: z
    .preprocess(
      (v) => (typeof v === "string" ? [v] : v),
      z.array(z.string().min(1).max(100)).optional(),
    )
    .describe("按角色筛选（多值；兼容单值）"),
  banned: z
    .preprocess(
      // OCR-M1：URL 查询字符串场景（"true"/"false"）与原生布尔双兼容
      (v) => (v === "true" || v === "false" ? v === "true" : v),
      z.boolean().optional(),
    )
    .describe("按禁用状态筛选"),
  loginMethod: z.string().optional().describe("按最近登录方式筛选（email/casdoor 等）"),
  sortBy: z
    .enum(["createdAt", "name", "email"])
    .optional()
    .default("createdAt")
    .describe("排序字段"),
  sortDirection: z.enum(["asc", "desc"]).optional().default("desc").describe("排序方向"),
});

/** 新建角色 */
export const CreateRoleSchema = z.object({
  name: z.string().min(1).max(100).describe("角色名称"),
  description: z.string().optional().describe("角色描述"),
  permissions: z.array(z.string()).default([]).describe("权限列表（如 users:read）"),
});

/** 新建组织 */
export const CreateOrganizationSchema = z.object({
  name: z.string().min(1).max(100).describe("组织名称"),
  description: z.string().optional().describe("组织描述"),
  parentId: z.string().optional().describe("父组织 ID（顶层组织不填）"),
});
