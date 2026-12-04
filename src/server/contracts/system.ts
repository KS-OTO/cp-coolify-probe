/**
 * System oRPC Contract（契约 §7.2.10）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 * health 公开且不含敏感信息；settings 读写 system_settings 键值表（§12.1）；
 * version 提供运行实例版本与构建信息（版本号唯一来源 version.json，见
 * docs/requirements/version-management.md）。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, successOutputSchema } from "@/server/schemas/common";

import { protectedSpec, publicSpec } from "./security";

/** 健康检查响应（公开，无敏感信息） */
export const healthOutputSchema = z
  .object({
    status: z.literal("ok").describe("服务状态"),
    version: z.string().describe("应用版本"),
    uptime: z.number().nonnegative().describe("运行时长（秒）"),
    db: z.enum(["ok", "error"]).describe("数据库连通性"),
  })
  .meta({
    id: "HealthStatus",
    examples: [{ status: "ok", version: "0.1.1", uptime: 86400, db: "ok" }],
  });

/** 运行状态详情响应 */
export const systemStatusOutputSchema = z
  .object({
    status: z.enum(["ok", "degraded", "error"]).describe("整体运行状态"),
    version: z.string().describe("应用版本"),
    uptime: z.number().nonnegative().describe("运行时长（秒）"),
    database: z
      .object({
        status: z.enum(["ok", "error"]).describe("数据库状态"),
        latencyMs: z.number().nonnegative().describe("查询延迟（毫秒）"),
      })
      .describe("数据库详情"),
  })
  .meta({
    id: "SystemStatus",
    examples: [
      {
        status: "ok",
        version: "0.1.1",
        uptime: 86400,
        database: { status: "ok", latencyMs: 3 },
      },
    ],
  });

/** 版本与构建信息响应（业务后台版本查询；版本号唯一来源 version.json） */
export const versionOutputSchema = z
  .object({
    version: z.string().describe("语义化版本（纯数值三段，如 0.1.1；无 v 前缀）"),
    commitSha: z
      .string()
      .nullable()
      .describe("构建提交短 SHA（APP_COMMIT_SHA 注入；未配置为 null）"),
    buildTime: z
      .string()
      .nullable()
      .describe("构建时间（APP_BUILD_TIME 注入，ISO 8601；未配置为 null）"),
    environment: z.string().describe("运行环境（NODE_ENV）"),
    uptime: z.number().nonnegative().describe("运行时长（秒）"),
  })
  .meta({
    id: "VersionInfo",
    examples: [
      {
        version: "0.1.1",
        commitSha: "a1b2c3d",
        buildTime: "2026-01-15T08:30:00Z",
        environment: "production",
        uptime: 86400,
      },
    ],
  });

/** 修改系统参数入参 */
export const updateSystemSettingsInputSchema = z
  .object({
    settings: z
      .record(z.string(), z.string())
      .describe("待更新的系统参数键值表")
      .meta({
        examples: [
          {
            "site.name": "示例站点",
            "site.description": "面向团队的知识库",
            "maintenance.mode": "false",
          },
        ],
      }),
  })
  .meta({
    examples: [
      {
        settings: {
          "site.name": "示例站点",
          "site.description": "面向团队的知识库",
          "maintenance.mode": "false",
        },
      },
    ],
  });

/** System 契约集合 */
export const systemContract = {
  health: oc
    .route({
      method: "GET",
      path: "/health",
      summary: "健康检查（DB 连通性 + 版本 + uptime，公开）",
      description:
        "服务健康检查，探测数据库连通性（select 1）并返回应用版本与运行时长。权限：公开（无需认证，游客可访问）。副作用：无（只读），且不含敏感信息。约束：数据库探测失败时 db 字段返回 error，不抛出异常。",
      successDescription: "健康检查结果（服务状态、版本、uptime、DB 连通性）",
      tags: ["system"],
      spec: publicSpec,
    })
    .output(healthOutputSchema)
    .errors(commonErrors),

  status: oc
    .route({
      method: "GET",
      path: "/system/status",
      summary: "运行状态详情（DB/缓存/依赖，P2 扩展）",
      description:
        "查看系统运行状态详情，包括整体状态、数据库状态与查询延迟。权限：需 status.view 权限点。副作用：无（只读）。约束：数据库延迟为本次探测实测值；后续版本将扩展缓存与依赖检测（P2）。",
      successDescription: "运行状态详情响应（整体状态、版本、uptime、数据库详情）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .output(systemStatusOutputSchema)
    .errors(commonErrors),

  version: oc
    .route({
      method: "GET",
      path: "/system/version",
      summary: "当前运行实例版本与构建信息（Admin）",
      description:
        "查询当前运行实例的版本与构建信息（版本号、提交短 SHA、构建时间、运行环境、uptime）。权限：需 system.view 权限点。副作用：无（只读）。约束：版本号唯一来源为 version.json（经 src/lib/version.ts 读取）；commitSha 与 buildTime 未配置时为 null。",
      successDescription: "版本与构建信息响应",
      tags: ["system"],
      spec: protectedSpec,
    })
    .output(versionOutputSchema)
    .errors(commonErrors),

  settings: {
    get: oc
      .route({
        method: "GET",
        path: "/system/settings",
        summary: "系统参数（键值表）",
        description:
          "读取全部系统参数，返回 system_settings 键值表。权限：需 system.view 权限点。副作用：无（只读）。约束：表未落地前返回空键值表。",
        successDescription: "系统参数键值表响应",
        tags: ["system"],
        spec: protectedSpec,
      })
      .output(z.record(z.string(), z.string()).describe("系统参数键值表"))
      .errors(commonErrors),

    update: oc
      .route({
        method: "PATCH",
        path: "/system/settings",
        summary: "修改系统参数（键值表）",
        description:
          "批量更新系统参数，写入 system_settings 键值表并记录操作审计。权限：需 system.edit 权限点。副作用：写操作，修改经审计中间件落库（含操作人 ID）。约束：入参为字符串键值表，仅更新传入的键。",
        successDescription: "更新成功响应（ok）",
        tags: ["system"],
        spec: protectedSpec,
      })
      .input(updateSystemSettingsInputSchema)
      .output(successOutputSchema)
      .errors(commonErrors),
  },
};
