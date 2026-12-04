/**
 * Audit oRPC Contract（契约 §7.2.5）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema, paginationInputSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** 登录日志 DTO */
export const loginLogSchema = z
  .object({
    id: z
      .string()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("日志 ID"),
    userId: z
      .string()
      .nullable()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("用户 ID（匿名失败可为 null）"),
    email: z
      .string()
      .meta({ examples: ["zhangsan@example.com"] })
      .describe("登录邮箱"),
    ip: z
      .string()
      .meta({ examples: ["192.168.1.100"] })
      .describe("客户端 IP（IPv4/IPv6）"),
    userAgent: z
      .string()
      .meta({ examples: ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0"] })
      .describe("客户端 User-Agent 原始串"),
    result: z
      .enum(["success", "error"])
      .meta({ examples: ["success"] })
      .describe("登录结果"),
    failReason: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("失败原因（截断 200 字符；成功为 null）"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("登录时间"),
  })
  .meta({ id: "LoginLogItem" })
  .describe("登录日志 DTO");

/** 登录日志查询入参 */
export const loginLogListQuerySchema = paginationInputSchema.extend({
  userId: z
    .string()
    .optional()
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
    .describe("按用户 ID 筛选"),
  result: z
    .enum(["success", "error"])
    .optional()
    .meta({ examples: ["success"] })
    .describe("登录结果筛选"),
  startDate: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-01-01T00:00:00Z"] })
    .describe("起始时间（含）"),
  endDate: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-01-31T23:59:59Z"] })
    .describe("结束时间（含）"),
  ip: z
    .string()
    .optional()
    .meta({ examples: ["192.168.1.100"] })
    .describe("按客户端 IP 筛选"),
});

/** 登录日志分页响应 */
export const loginLogListOutputSchema = z
  .object({
    items: z.array(loginLogSchema).describe("登录日志列表"),
    total: z.number().int().nonnegative().describe("总条数"),
    page: z.number().int().positive().describe("当前页"),
    pageSize: z.number().int().positive().describe("每页条数"),
  })
  .describe("登录日志分页响应");

/** 操作类型词表（`<resource>.<action>` 或历史 CRUD 值；1..64 字符） */
export const operationTypeSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .meta({ examples: ["user.update", "CREATE"] })
  .describe("操作类型（resource.action；兼容历史 CRUD 值）");

/** 操作日志 DTO */
export const operationLogSchema = z
  .object({
    id: z
      .string()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("日志 ID"),
    userId: z
      .string()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("操作用户 ID"),
    userName: z
      .string()
      .meta({ examples: ["张三"] })
      .describe("用户名快照"),
    operationType: operationTypeSchema,
    targetResource: z
      .string()
      .nullable()
      .meta({ examples: ["users"] })
      .describe("目标资源（users/roles/...）"),
    targetId: z
      .string()
      .nullable()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("目标资源 ID"),
    summary: z
      .string()
      .nullable()
      .meta({ examples: ["更新用户状态为禁用"] })
      .describe("变更摘要"),
    ip: z
      .string()
      .meta({ examples: ["192.168.1.100"] })
      .describe("操作 IP"),
    requestId: z
      .string()
      .nullable()
      .meta({ examples: ["3f2a4c1e-9b8d-4e7f-a6c5-0d1e2f3a4b5c"] })
      .describe("请求关联 ID（历史行为 null）"),
    actorRole: z
      .string()
      .nullable()
      .meta({ examples: ["admin"] })
      .describe("操作者角色快照"),
    status: z
      .enum(["success", "error"])
      .meta({ examples: ["success"] })
      .describe("结果状态（失败操作也有审计行）"),
    errorCode: z
      .string()
      .nullable()
      .meta({ examples: ["FORBIDDEN"] })
      .describe("失败错误码（ORPCError code；成功为 null）"),
    metadata: z
      .record(z.string(), z.unknown())
      .nullable()
      .describe("扩展元信息（脱敏小对象，可为 null）"),
    source: z
      .string()
      .meta({ examples: ["orpc"] })
      .describe("写入来源（auth-hook / plugin-hook / orpc / legacy）"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("操作时间"),
  })
  .meta({ id: "OperationLogItem" })
  .describe("操作日志 DTO");

/** 操作日志查询入参 */
export const operationLogListQuerySchema = paginationInputSchema.extend({
  operationType: operationTypeSchema
    .optional()
    .describe("操作类型筛选（resource.action；兼容历史 CRUD 值）"),
  userId: z
    .string()
    .optional()
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
    .describe("按操作用户 ID 筛选"),
  startDate: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-01-01T00:00:00Z"] })
    .describe("起始时间（含）"),
  endDate: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-01-31T23:59:59Z"] })
    .describe("结束时间（含）"),
  resource: z
    .string()
    .optional()
    .meta({ examples: ["users"] })
    .describe("目标资源筛选（users/roles/...）"),
});

/** 操作日志分页响应 */
export const operationLogListOutputSchema = z
  .object({
    items: z.array(operationLogSchema).describe("操作日志列表"),
    total: z.number().int().nonnegative().describe("总条数"),
    page: z.number().int().positive().describe("当前页"),
    pageSize: z.number().int().positive().describe("每页条数"),
    /** 词表下拉数据源：库内实际出现的操作类型（并集历史 CRUD 兼容值，升序） */
    distinctTypes: z
      .array(operationTypeSchema)
      .meta({ examples: [["CREATE", "user.update"]] })
      .describe("可选操作类型（管理端筛选项）"),
  })
  .describe("操作日志分页响应");

/** 审计日志详情（登录/操作单条，契约 §7.2.5 audit.get） */
export const auditDetailSchema = z
  .object({
    id: z
      .string()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("日志 ID"),
    type: z
      .enum(["login", "operation"])
      .meta({ examples: ["operation"] })
      .describe("日志类型（login=登录日志 / operation=操作日志）"),
    userId: z
      .string()
      .nullable()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("用户 ID（匿名失败可为 null）"),
    userName: z
      .string()
      .nullable()
      .meta({ examples: ["张三"] })
      .describe("用户名快照（操作日志）"),
    email: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("登录邮箱（登录日志）"),
    ip: z
      .string()
      .meta({ examples: ["192.168.1.100"] })
      .describe("客户端 IP（IPv4/IPv6）"),
    userAgent: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("客户端 User-Agent 原始串（登录日志）"),
    result: z
      .enum(["success", "error"])
      .nullable()
      .meta({ examples: [null] })
      .describe("登录结果（登录日志）"),
    failReason: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("失败原因（登录日志）"),
    operationType: operationTypeSchema
      .nullable()
      .meta({ examples: ["user.update"] })
      .describe("操作类型（操作日志；resource.action 或历史 CRUD 值）"),
    targetResource: z
      .string()
      .nullable()
      .meta({ examples: ["users"] })
      .describe("目标资源（操作日志）"),
    targetId: z
      .string()
      .nullable()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("目标资源 ID（操作日志）"),
    summary: z
      .string()
      .nullable()
      .meta({ examples: ["更新用户状态为禁用"] })
      .describe("变更摘要（操作日志）"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("时间"),
  })
  .meta({ id: "LogDetail" })
  .describe("审计日志详情");

/** Audit 契约集合 */
export const auditContract = {
  loginLogs: oc
    .route({
      method: "GET",
      path: "/audit/login-logs",
      summary: "登录日志分页（筛选：用户/结果/时间/IP）",
      description:
        "分页查询登录审计日志。权限：audit.view。副作用：无（只读）。约束：支持按用户 ID、登录结果、起止时间、IP 筛选，仅记录不含敏感内容的登录事件。",
      successDescription: "登录日志分页响应（items/total/page/pageSize）",
      tags: ["audit"],
      spec: protectedSpec,
    })
    .input(loginLogListQuerySchema)
    .output(loginLogListOutputSchema)
    .errors(commonErrors),

  operationLogs: oc
    .route({
      method: "GET",
      path: "/audit/operation-logs",
      summary: "操作日志分页（筛选：类型/用户/时间/资源）",
      description:
        "分页查询操作审计日志。权限：audit.view。副作用：无（只读）。约束：支持按操作类型（resource.action 词表，兼容历史 CRUD 值）、操作用户、起止时间、目标资源筛选；响应额外返回 distinctTypes 供管理端下拉取值。",
      successDescription: "操作日志分页响应（items/total/page/pageSize）",
      tags: ["audit"],
      spec: protectedSpec,
    })
    .input(operationLogListQuerySchema)
    .output(operationLogListOutputSchema)
    .errors(commonErrors),

  get: oc
    .route({
      method: "GET",
      path: "/audit/{id}",
      summary: "审计日志详情（登录/操作单条）",
      description:
        "按 ID 查询单条审计日志详情。权限：audit.view。副作用：无（只读）。约束：按日志类型返回登录日志（结果/失败原因/UA）或操作日志（操作类型/目标资源/摘要）字段。",
      successDescription: "审计日志详情响应（type=login 或 operation）",
      tags: ["audit"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(auditDetailSchema)
    .errors(commonErrors),
};
