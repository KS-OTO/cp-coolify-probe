/**
 * SMS oRPC Contract（Phase 5：短信通道管理 + 测试发送）。
 *
 * contract-first：管理端页面经 Server Action 薄壳复用同一批 procedure，
 * REST 面与 UI 面永不漂移。权限：读取需 `system.view`，写入/测试发送需
 * `system.edit`；写操作经 `auditWriteMiddleware` 落 operation_logs。
 *
 * @remarks 密钥为只写字段：入参 `secret` 留空表示保持现有密文，输出永不含密文/明文。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import {
  smsMethodValues,
  smsProviderCodeValues,
  smsScenarioValues,
} from "@/db/schema/sms-providers";
import { commonErrors, idParamSchema, successOutputSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** 供应商 DTO（管理端列表/详情；无密钥字段） */
export const smsProviderSchema = z
  .object({
    id: z.string().describe("供应商 ID"),
    code: z.enum(smsProviderCodeValues).describe("通道标识"),
    name: z.string().describe("展示名"),
    enabled: z.boolean().describe("是否生效（全局唯一）"),
    endpoint: z.string().describe("接口端点主机名（API）"),
    method: z.enum(smsMethodValues).describe("请求方法"),
    authType: z.literal("access_key").describe("鉴权方式"),
    accessKeyId: z.string().describe("访问密钥 ID（密钥仅密文存储）"),
    secretConfigured: z.boolean().describe("密钥是否已配置"),
    signName: z.string().describe("短信签名"),
    templateCode: z.string().describe("模板 CODE"),
    scenario: z.enum(smsScenarioValues).describe("首选业务场景"),
    priority: z.number().int().describe("列表排序权重"),
    createdAt: z.iso.datetime().describe("创建时间"),
    updatedAt: z.iso.datetime().describe("更新时间"),
  })
  .meta({ id: "SmsProvider" });

/** 端点主机名（不含协议/路径；发送侧强制 https） */
const endpointSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i, "端点必须是主机名（可含端口）")
  .describe("接口端点主机名（API，如 dysmsapi.aliyuncs.com）");

/** 新建供应商入参 */
export const smsProviderCreateInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100).describe("展示名"),
    endpoint: endpointSchema.default("dysmsapi.aliyuncs.com"),
    method: z.enum(smsMethodValues).default("POST"),
    accessKeyId: z.string().trim().min(1).max(128).describe("访问密钥 ID"),
    secret: z.string().trim().min(1).max(512).describe("访问密钥 Secret（只写，加密入库）"),
    signName: z.string().trim().min(1).max(100).describe("短信签名"),
    templateCode: z.string().trim().min(1).max(100).describe("模板 CODE"),
    scenario: z.enum(smsScenarioValues).default("verify"),
    priority: z.number().int().min(0).max(10_000).default(100),
  })
  .meta({ id: "SmsProviderCreateInput" });

/** 更新供应商入参（secret 留空 = 保持现有密文） */
export const smsProviderUpdateInputSchema = smsProviderCreateInputSchema
  .extend({
    secret: z.string().trim().max(512).default("").describe("访问密钥 Secret（留空保持现有密钥）"),
  })
  .meta({ id: "SmsProviderUpdateInput" });

/** 切换生效通道入参（id=null 表示停用全部） */
export const smsActiveInputSchema = z
  .object({
    id: z.string().min(1).nullable().describe("目标供应商 ID；null 停用全部"),
  })
  .meta({ id: "SmsActiveInput" });

/** 测试发送入参 */
export const smsTestSendInputSchema = z
  .object({
    providerId: z.string().min(1).describe("供应商 ID（仅允许测试已保存的通道）"),
    phoneNumber: z.string().trim().min(8).max(20).describe("目标号码（仅测试环境使用）"),
    scenario: z.enum(smsScenarioValues).default("verify"),
  })
  .meta({ id: "SmsTestSendInput" });

/** 测试发送结果 */
export const smsTestSendOutputSchema = z
  .object({
    ok: z.literal(true).describe("是否发送成功"),
    requestId: z.string().nullable().describe("供应商请求 ID"),
  })
  .meta({ id: "SmsTestSendResult" });

/** 供应商列表响应 */
export const smsProviderListOutputSchema = z
  .object({
    items: z.array(smsProviderSchema).describe("供应商列表（priority 升序）"),
  })
  .meta({ id: "SmsProviderList" });

/** 供应商详情响应 */
export const smsProviderOutputSchema = z
  .object({ provider: smsProviderSchema.describe("供应商详情") })
  .meta({ id: "SmsProviderDetail" });

/** SMS 契约集合 */
export const smsContract = {
  list: oc
    .route({
      method: "GET",
      path: "/system/sms/providers",
      summary: "短信供应商列表（Admin）",
      description:
        "列出全部短信通道配置（priority 升序）。权限：需 system.view 权限点。副作用：无（只读）。约束：只回传密钥是否已配置，永不回传密文或明文。",
      successDescription: "短信供应商列表（无密钥）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .output(smsProviderListOutputSchema)
    .errors(commonErrors),

  get: oc
    .route({
      method: "GET",
      path: "/system/sms/providers/{id}",
      summary: "短信供应商详情（Admin）",
      description:
        "按 ID 读取单个短信通道配置。权限：需 system.view 权限点。副作用：无（只读）。约束：记录不存在返回 NOT_FOUND。",
      successDescription: "短信供应商详情（无密钥）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(smsProviderOutputSchema)
    .errors(commonErrors),

  create: oc
    .route({
      method: "POST",
      path: "/system/sms/providers",
      successStatus: 201,
      summary: "新建短信供应商（Admin）",
      description:
        "新建短信通道配置（默认不启用，需显式激活）。权限：需 system.edit 权限点。副作用：写操作，密钥经 AES-256-GCM 加密入库并记录操作审计。约束：同一时刻至多一条生效通道。",
      successDescription: "新建的供应商（无密钥）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .input(smsProviderCreateInputSchema)
    .output(smsProviderOutputSchema)
    .errors(commonErrors),

  update: oc
    .route({
      method: "PATCH",
      path: "/system/sms/providers/{id}",
      summary: "修改短信供应商（Admin）",
      description:
        "修改短信通道的签名/模板/端点/密钥。权限：需 system.edit 权限点。副作用：写操作，密钥变更经加密落库并记录操作审计。约束：secret 留空表示保持现有密钥；改配置后下一次发送立即生效。",
      successDescription: "更新后的供应商（无密钥）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .input(idParamSchema.and(smsProviderUpdateInputSchema))
    .output(smsProviderOutputSchema)
    .errors(commonErrors),

  setActive: oc
    .route({
      method: "PUT",
      path: "/system/sms/providers/active",
      summary: "切换生效短信通道（Admin）",
      description:
        "原子切换唯一生效的短信通道（id=null 表示停用全部）。权限：需 system.edit 权限点。副作用：写操作并记录操作审计。约束：发送侧每次调用重新读取生效通道，切换无需重启服务。",
      successDescription: "切换结果（ok）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .input(smsActiveInputSchema)
    .output(successOutputSchema)
    .errors(commonErrors),

  testSend: oc
    .route({
      method: "POST",
      path: "/system/sms/providers/test-send",
      summary: "测试发送短信（Admin）",
      description:
        "使用已保存的通道配置向指定号码发送一条真实测试短信。权限：需 system.edit 权限点。副作用：外部运营商调用（产生费用）并记录操作审计。约束：号码只用于本次发送、不落库；发送失败返回稳定错误码。",
      successDescription: "发送结果（供应商请求 ID）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .input(smsTestSendInputSchema)
    .output(smsTestSendOutputSchema)
    .errors(commonErrors),

  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/system/sms/providers/{id}",
      summary: "删除短信供应商（Admin）",
      description:
        "删除已停用的短信通道配置（含加密密钥）。权限：需 system.edit 权限点。副作用：删除配置并记录操作审计。约束：生效中的通道禁止删除，须先切换或停用；记录不存在返回 NOT_FOUND；删除生效通道返回 CONFLICT。",
      successDescription: "无响应体（204）",
      tags: ["system"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .errors(commonErrors),
};
