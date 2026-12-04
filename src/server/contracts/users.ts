import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";
import {
  setUserStatusInputSchema,
  userCreateInputSchema,
  userDashboardStatsSchema,
  userDetailSchema,
  userListOutputSchema,
  userListQuerySchema,
  userSessionParamSchema,
  userUpdateInputSchema,
} from "./users-schemas";
// W13-c 拆分（lint max-lines）：schema 定义迁至 ./users-schemas（Barrel 再导出保持既有引用面）
export * from "./users-schemas";

export const usersContract = {
  list: oc
    .route({
      method: "GET",
      path: "/users",
      summary: "用户分页列表",
      tags: ["users"],
      spec: protectedSpec,
      queryStyles: { role: "array" },
      description:
        "按关键词（邮箱/姓名/手机号）、角色、禁用状态、登录方式、手机号绑定与验证状态筛选并分页返回用户列表。权限：users.view。副作用：无（只读）。约束：pageSize 上限 100，只读查询不落审计；手机号仅管理员接口返回完整值。",
      successDescription: "用户分页列表响应（items + total + page + pageSize）",
    })
    .input(userListQuerySchema)
    .output(userListOutputSchema)
    .errors(commonErrors),

  get: oc
    .route({
      method: "GET",
      path: "/users/{id}",
      summary: "用户详情",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "按 ID 返回单个用户详情，含手机号与验证状态（管理员可见完整号码）、外部角色快照（externalRole/externalRoleProvider）。权限：users.detail。副作用：无（只读）。约束：用户不存在返回 404。",
      successDescription: "用户详情响应",
    })
    .input(idParamSchema)
    .output(userDetailSchema)
    .errors(commonErrors),

  create: oc
    .route({
      method: "POST",
      path: "/users",
      successStatus: 201,
      summary: "新建用户（admin 代建）",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "管理员代建用户账号并设置初始密码，角色必须存在于角色目录（默认 normal-user）。权限：users.create。副作用：写操作，经审计中间件落库；邮箱唯一冲突返回 409。约束：密码 8–128 位，事务内建户。",
      successDescription: "新建用户详情响应",
    })
    .input(userCreateInputSchema)
    .output(userDetailSchema)
    .errors(commonErrors),

  update: oc
    .route({
      method: "PATCH",
      path: "/users/{id}",
      summary: "编辑用户",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "修改用户姓名与角色；改角色仅 admin 可操作且不能修改自己，角色需目录白名单精确匹配，最后一个 admin 不可降权。权限：users.edit。副作用：写操作，经审计中间件落库。约束：LAST_ADMIN 事务内判定（409），非法角色返回 400。",
      successDescription: "更新后用户详情响应",
    })
    .input(userUpdateInputSchema)
    .output(userDetailSchema)
    .errors(commonErrors),

  setStatus: oc
    .route({
      method: "POST",
      path: "/users/{id}/status",
      summary: "启用/禁用用户",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "启用或禁用用户账号；禁用即销毁其全部会话。权限：users.status。副作用：写操作，经审计中间件落库。约束：不能操作自己（403），已删除用户不可恢复启用（403），不能禁用最后一个 admin（409）。",
      successDescription: "状态更新后的用户详情响应",
    })
    .input(setUserStatusInputSchema)
    .output(userDetailSchema)
    .errors(commonErrors),

  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/users/{id}",
      summary: "删除用户（软删）",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "软删除用户并匿名化个人信息，形成不可恢复的墓碑终态。权限：users.delete。副作用：写操作，事务内落审计。约束：不能删除自己（403），最后一个 admin 不可删除（409），目标不存在返回 404。",
      successDescription: "无响应体（204）",
    })
    .input(idParamSchema)
    .errors(commonErrors),

  dashboard: oc
    .route({
      method: "GET",
      path: "/users/dashboard-stats",
      summary: "Admin 工作台统计",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "返回 Admin 工作台统计：用户总数、活跃（未禁用）用户数、角色数与组织数。权限：users.view。副作用：无（只读）。约束：聚合实时数据。",
      successDescription: "工作台统计响应（totalUsers/activeUsers/totalRoles/totalOrganizations）",
    })
    .output(userDashboardStatsSchema)
    .errors(commonErrors),

  forceLogout: oc
    .route({
      method: "POST",
      path: "/users/{id}/force-logout",
      summary: "强制下线目标用户全部会话",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "撤销目标用户的全部会话，使其立即下线。权限：users.force-logout。副作用：写操作，经审计中间件落库。约束：返回实际撤销的会话条数。",
      successDescription: "被下线会话条数",
    })
    .input(idParamSchema)
    .output(
      z
        .object({
          revokedCount: z
            .number()
            .int()
            .nonnegative()
            .meta({ examples: [3] })
            .describe("下线条数"),
        })
        .meta({ examples: [{ revokedCount: 3 }] }),
    )
    .errors(commonErrors),

  sessions: oc
    .route({
      method: "GET",
      path: "/users/{id}/sessions",
      summary: "目标用户会话列表（管理员视角）",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "按管理员视角查询目标用户的会话列表，含 IP、User-Agent、创建与过期时间。权限：users.force-logout。副作用：无（只读）。约束：目标用户不存在或无会话返回空列表。",
      successDescription: "会话列表响应",
    })
    .input(idParamSchema)
    .output(
      z
        .array(
          z.object({
            id: z
              .string()
              .meta({ examples: ["8fKd02mQHwNvXyZa1BcDe"] })
              .describe("会话 ID"),
            ipAddress: z
              .string()
              .nullable()
              .meta({ examples: ["203.0.113.7"] })
              .describe("客户端 IP 地址"),
            userAgent: z
              .string()
              .nullable()
              .meta({ examples: ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0"] })
              .describe("客户端 User-Agent"),
            createdAt: z.iso
              .datetime()
              .meta({ examples: ["2026-01-15T08:30:00Z"] })
              .describe("创建时间"),
            expiresAt: z.iso
              .datetime()
              .meta({ examples: ["2026-01-22T08:30:00Z"] })
              .describe("过期时间"),
            impersonatedBy: z
              .string()
              .nullable()
              .meta({ examples: [null] })
              .describe("代登录发起人（管理员用户 ID；普通会话为 null）"),
          }),
        )
        .meta({
          examples: [
            [
              {
                id: "8fKd02mQHwNvXyZa1BcDe",
                ipAddress: "203.0.113.7",
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0",
                createdAt: "2026-01-15T08:30:00Z",
                expiresAt: "2026-01-22T08:30:00Z",
                impersonatedBy: null,
              },
            ],
          ],
        })
        .describe("会话列表"),
    )
    .errors(commonErrors),

  revokeSession: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/users/{id}/sessions/{sessionId}",
      summary: "吊销目标用户的单个会话",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "按会话 ID 吊销目标用户的一个会话。实现经官方 `auth.api.revokeUserSession`（服务端持有会话令牌，绝不下发客户端）。权限：users.force-logout。副作用：写操作，经审计中间件落库。约束：会话不存在或不属于该用户返回 404。",
      successDescription: "无响应体（204）",
    })
    .input(userSessionParamSchema)
    .errors(commonErrors),

  batchStatus: oc
    .route({
      method: "POST",
      path: "/users/batch-status",
      summary: "批量启用/禁用（≤50/批，逐条审计）",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "批量启用或禁用用户，逐条审计落库。权限：users.status。副作用：写操作，逐条审计。约束：每批 ≤50 个 ID，批次不能包含自己（403），返回生效条数。",
      successDescription: "生效条数",
    })
    .input(
      z.object({
        ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .meta({ examples: [["V1StGXR8_Z5jdHi6B-myT", "uXk29fLmQpR7sTaB4cDe0"]] })
          .describe("用户 ID 列表（≤50）"),
        disabled: z
          .boolean()
          .meta({ examples: [true] })
          .describe("禁用状态（true=禁用，false=启用）"),
        reason: z
          .string()
          .max(200)
          .optional()
          .meta({ examples: ["批量禁用，待实名复核"] })
          .describe("原因"),
      }),
    )
    .output(
      z
        .object({
          affected: z
            .number()
            .int()
            .nonnegative()
            .meta({ examples: [2] })
            .describe("生效条数"),
        })
        .meta({ examples: [{ affected: 2 }] }),
    )
    .errors(commonErrors),

  batchRole: oc
    .route({
      method: "POST",
      path: "/users/batch-role",
      summary: "批量改角色（≤50/批，逐条审计）",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "批量修改用户角色（admin/user），逐条审计落库。权限：users.edit。副作用：写操作，逐条审计。约束：每批 ≤50 个 ID，批次不能包含自己（403），返回生效条数。",
      successDescription: "生效条数",
    })
    .input(
      z.object({
        ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .meta({ examples: [["V1StGXR8_Z5jdHi6B-myT", "uXk29fLmQpR7sTaB4cDe0"]] })
          .describe("用户 ID 列表（≤50）"),
        role: z
          .string()
          .min(1)
          .max(100)
          .meta({ examples: ["admin"] })
          .describe(
            "目标角色（角色目录内名称；目录校验在 procedure 层，非法角色 400 零变更——A-23 与单条路径同一不变量源）",
          ),
      }),
    )
    .output(
      z
        .object({
          affected: z
            .number()
            .int()
            .nonnegative()
            .meta({ examples: [2] })
            .describe("生效条数"),
        })
        .meta({ examples: [{ affected: 2 }] }),
    )
    .errors(commonErrors),

  batchDelete: oc
    .route({
      method: "POST",
      path: "/users/batch-delete",
      summary: "批量软删除（≤50/批，禁用+匿名化）",
      tags: ["users"],
      spec: protectedSpec,
      description:
        "批量软删除用户：禁用账号并匿名化个人信息，形成不可恢复墓碑，逐条审计落库。权限：users.delete。副作用：写操作，逐条审计。约束：每批 ≤50 个 ID，批次不能包含自己（403），返回生效条数。",
      successDescription: "生效条数",
    })
    .input(
      z.object({
        ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .meta({ examples: [["V1StGXR8_Z5jdHi6B-myT"]] })
          .describe("用户 ID 列表（≤50）"),
      }),
    )
    .output(
      z
        .object({
          affected: z
            .number()
            .int()
            .nonnegative()
            .meta({ examples: [1] })
            .describe("生效条数"),
        })
        .meta({ examples: [{ affected: 1 }] }),
    )
    .errors(commonErrors),
};
