/**
 * Email oRPC Contract（管理面：SMTP 服务 CRUD / 启停 / 测试发送）。
 *
 * contract-first：REST 面与现有管理端 Server Action（`src/actions/email.ts`）
 * 共用同一数据层与校验 Schema（`src/schemas/email.ts` + `src/data/email.ts`），
 * 避免两套实现漂移。权限：读取需 `system.view`，写入/测试发送需
 * `system.edit`；写操作经 `auditWriteMiddleware` 落 operation_logs。
 *
 * @remarks 密码为只写字段：入参 `password` 留空（更新）表示保持现有密文，
 * 输出永不含密文/明文。输入校验复用 `src/schemas/email.ts`（与 Server
 * Actions 同源），加密落库由 `src/data/email.ts` 负责。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { emailManagementSourceValues } from "@/lib/email/domain";
import {
  createEmailProviderSchema,
  emailProviderIdSchema,
  updateEmailProviderSchema,
} from "@/schemas/email";
import { commonErrors, idParamSchema, successOutputSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** SMTP 服务 DTO（管理端列表/详情；无密码字段） */
export const emailProviderSchema = z
  .object({
    id: z.string().describe("服务 ID"),
    sourceId: z.enum(emailManagementSourceValues).describe("管理源（当前仅 better_auth 可用）"),
    name: z.string().describe("展示名"),
    host: z.string().describe("邮件服务器主机名（SMTP）"),
    port: z.number().int().describe("邮件服务器端口（SMTP，25/465/587/2525）"),
    secure: z.boolean().describe("是否使用隐式 TLS"),
    username: z.string().describe("邮件服务器用户名（SMTP）"),
    fromAddress: z.string().describe("默认发件地址"),
    fromName: z.string().describe("默认发件人名称"),
    replyTo: z.string().nullable().describe("默认回复地址"),
    maxRetries: z.number().int().min(0).max(5).describe("旧字段：网关路由重试次数的兼容回填"),
    enabled: z.boolean().describe("旧字段：是否默认生效（网关上线后不再作为启用开关）"),
    gatewayPriority: z
      .number()
      .int()
      .min(1)
      .max(100)
      .nullable()
      .describe("邮件网关优先级；null 表示未接入网关"),
    passwordConfigured: z.boolean().describe("密码是否已配置"),
    createdAt: z.iso.datetime().describe("创建时间"),
    updatedAt: z.iso.datetime().describe("更新时间"),
  })
  .meta({ id: "EmailProvider" });

/** 新建入参（复用 Server Action 同源校验：主机名/TLS 配对/端口白名单） */
export const emailProviderCreateInputSchema = createEmailProviderSchema.meta({
  id: "EmailProviderCreateInput",
});

/** 更新入参（密码留空 = 保持现有密文；端口与 TLS 必须成对出现） */
export const emailProviderUpdateInputSchema = updateEmailProviderSchema.meta({
  id: "EmailProviderUpdateInput",
});

/** 切换生效服务入参（id=null 已废弃：空网关会阻断认证邮件） */
export const emailActiveInputSchema = z
  .object({
    id: z.string().min(1).nullable().describe("目标服务 ID；null 已废弃并返回 CONFLICT"),
  })
  .meta({ id: "EmailActiveInput" });

/** 测试发送入参 */
export const emailTestSendInputSchema = z
  .object({
    providerId: emailProviderIdSchema.describe("邮件服务 ID（SMTP，须已启用）"),
    to: z.email().optional().describe("收件人；缺省为当前管理员邮箱（仅受控邮箱自检）"),
  })
  .meta({ id: "EmailTestSendInput" });

/** 测试发送结果 */
export const emailTestSendOutputSchema = z
  .object({
    ok: z.literal(true).describe("是否发送成功"),
    accepted: z.literal(true).describe("邮件服务器是否接受该邮件（SMTP）"),
    messageId: z.string().nullable().describe("消息 ID（SMTP Message-ID）"),
  })
  .meta({ id: "EmailTestSendResult" });

/** 服务列表响应 */
export const emailProviderListOutputSchema = z
  .object({
    items: z.array(emailProviderSchema).describe("邮件服务列表（SMTP，创建时间倒序）"),
  })
  .meta({ id: "EmailProviderList" });

/** 服务详情响应 */
export const emailProviderOutputSchema = z
  .object({ provider: emailProviderSchema.describe("邮件服务详情（SMTP）") })
  .meta({ id: "EmailProviderDetail" });

/** 管理端路由元数据（统一 system 标签与鉴权声明） */
function adminRoute<T extends object>(meta: T) {
  return { ...meta, tags: ["system"], spec: protectedSpec };
}

/** Email 契约集合 */
export const emailContract = {
  list: oc
    .route(
      adminRoute({
        method: "GET",
        path: "/system/email/providers",
        summary: "SMTP 服务列表（Admin）",
        description:
          "列出全部 SMTP 服务配置（创建时间倒序）。权限：需 system.view 权限点。副作用：无（只读）。约束：只回传密码是否已配置，永不回传密文或明文。",
        successDescription: "SMTP 服务列表（无密码）",
      }),
    )
    .output(emailProviderListOutputSchema)
    .errors(commonErrors),

  get: oc
    .route(
      adminRoute({
        method: "GET",
        path: "/system/email/providers/{id}",
        summary: "SMTP 服务详情（Admin）",
        description:
          "按 ID 读取单个 SMTP 服务配置。权限：需 system.view 权限点。副作用：无（只读）。约束：记录不存在返回 NOT_FOUND。",
        successDescription: "SMTP 服务详情（无密码）",
      }),
    )
    .input(idParamSchema)
    .output(emailProviderOutputSchema)
    .errors(commonErrors),

  create: oc
    .route(
      adminRoute({
        method: "POST",
        path: "/system/email/providers",
        successStatus: 201,
        summary: "新建 SMTP 服务（Admin）",
        description:
          "新建 SMTP 服务配置（默认仅入账号池，不自动接入邮件网关）。权限：需 system.edit 权限点。副作用：写操作，密码经 AES-256-GCM 加密入库并记录操作审计。约束：是否参与发送由邮件网关勾选与优先级决定。",
        successDescription: "新建的服务（无密码）",
      }),
    )
    .input(emailProviderCreateInputSchema)
    .output(emailProviderOutputSchema)
    .errors(commonErrors),

  update: oc
    .route(
      adminRoute({
        method: "PATCH",
        path: "/system/email/providers/{id}",
        summary: "修改 SMTP 服务（Admin）",
        description:
          "修改 SMTP 服务的主机/端口/凭据/发件人信息。权限：需 system.edit 权限点。副作用：写操作，密码变更经加密落库并记录操作审计。约束：password 留空表示保持现有密码；端口与 TLS 模式必须成对出现。",
        successDescription: "更新后的服务（无密码）",
      }),
    )
    .input(idParamSchema.and(emailProviderUpdateInputSchema))
    .output(emailProviderOutputSchema)
    .errors(commonErrors),

  setActive: oc
    .route(
      adminRoute({
        method: "PUT",
        path: "/system/email/providers/active",
        summary: "兼容：将账号加入邮件网关（Admin）",
        description:
          "旧版“切换生效服务”的兼容入口：id 非空时把账号追加为最低优先级路由并保留既有网关配置；id=null 已废弃（空网关会阻断认证邮件）并返回 CONFLICT。新接入请直接使用邮件网关配置。权限：需 system.edit 权限点。副作用：写操作并记录操作审计。",
        successDescription: "切换结果（ok）",
      }),
    )
    .input(emailActiveInputSchema)
    .output(successOutputSchema)
    .errors(commonErrors),

  testSend: oc
    .route(
      adminRoute({
        method: "POST",
        path: "/system/email/providers/test-send",
        summary: "测试发送邮件（Admin）",
        description:
          "使用指定 SMTP 账号发送一封真实测试邮件（计入该账号当日网关额度）。权限：需 system.edit 权限点。副作用：真实 SMTP 投递并记录操作审计。约束：账号须存在；未接入网关时不限额；收件人缺省为当前管理员邮箱；失败只返回稳定错误码。",
        successDescription: "发送结果（SMTP Message-ID）",
      }),
    )
    .input(emailTestSendInputSchema)
    .output(emailTestSendOutputSchema)
    .errors(commonErrors),

  delete: oc
    .route(
      adminRoute({
        method: "DELETE",
        successStatus: 204,
        path: "/system/email/providers/{id}",
        summary: "删除 SMTP 服务（Admin）",
        description:
          "删除 SMTP 服务配置（含加密密码）。权限：需 system.edit 权限点。副作用：删除配置并记录操作审计。约束：已接入邮件网关的账号禁止删除，须先在网关取消勾选；记录不存在返回 NOT_FOUND；网关内账号返回 CONFLICT。",
        successDescription: "无响应体（204）",
      }),
    )
    .input(idParamSchema)
    .errors(commonErrors),
};
