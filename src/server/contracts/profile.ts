/**
 * Profile oRPC Contract（契约 §7.2.7）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 * 注销语义（P0-2）：软删除 = 禁用 + 匿名化，不物理删行。
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { commonErrors, idParamSchema, successOutputSchema } from "@/server/schemas/common";

import { protectedSpec } from "./security";

/** 用户资料 DTO（当前用户，含偏好） */
export const profileSchema = z
  .object({
    id: z.string().describe("用户 ID"),
    name: z.string().describe("显示名称"),
    email: z.string().nullable().describe("邮箱（可能为 null，OAuth 用户）"),
    emailVerified: z.boolean().describe("邮箱是否已验证"),
    image: z.string().nullable().describe("头像 URL"),
    bio: z.string().nullable().describe("个人简介"),
    timezone: z.string().nullable().describe("时区（IANA）"),
    locale: z.string().nullable().describe("语言偏好"),
    role: z
      .string()
      .max(100)
      .describe("角色（v2.2 目录：admin/normal-user/paid-user/自定义，勿再枚举收口）"),
    createdAt: z.iso.datetime().describe("注册时间"),
  })
  .meta({
    id: "ProfileDetail",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        name: "李四",
        email: "lisi@example.com",
        emailVerified: true,
        image: "https://example.com/avatar/lisi.png",
        bio: "后端工程师，热爱开源。",
        timezone: "Asia/Shanghai",
        locale: "zh-CN",
        role: "user",
        createdAt: "2026-01-15T08:30:00Z",
      },
    ],
  });

/** 更新资料入参（不含 email；changeEmail 已移除，S2） */
export const profileUpdateInputSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .meta({ examples: ["李四"] })
    .describe("显示名称"),
  bio: z
    .string()
    .max(500)
    .optional()
    .meta({ examples: ["后端工程师，热爱开源。"] })
    .describe("个人简介"),
  // #89 收紧：dataURL 已全面禁止（经 cookieCache 污染会话 Cookie）；仅允许
  // http(s) URL 或站点相对路径（本地驱动 /api/uploads/ 前缀），长度覆盖
  // CDN 域名 + 键的合理上限；协议白名单由服务端 user.update.before 统一兜底
  image: z
    .string()
    .max(500)
    .optional()
    .meta({ examples: ["https://example.com/avatar/lisi.png"] })
    .describe("头像（http(s) URL 或站点相对路径）"),
  timezone: z
    .string()
    .max(64)
    .optional()
    .meta({ examples: ["Asia/Shanghai"] })
    .describe("时区（IANA）"),
  locale: z
    .string()
    .max(16)
    .optional()
    .meta({ examples: ["zh-CN"] })
    .describe("语言偏好"),
});

/** 修改密码入参 */
export const changePasswordInputSchema = z.object({
  oldPassword: z
    .string()
    .min(1)
    .max(128)
    .meta({ examples: ["old-Pwd***"] })
    .describe("当前密码"),
  newPassword: z
    .string()
    .min(8)
    .max(128)
    .meta({ examples: ["new-Pwd***"] })
    .describe("新密码（至少 8 位）"),
});

/** 我的会话项 */
export const profileSessionSchema = z.object({
  id: z.string().describe("会话 ID"),
  ipAddress: z.string().nullable().describe("客户端 IP 地址"),
  userAgent: z.string().nullable().describe("客户端 User-Agent"),
  createdAt: z.iso.datetime().describe("创建时间"),
  expiresAt: z.iso.datetime().describe("过期时间"),
  isCurrent: z.boolean().describe("是否为当前会话"),
});

/** Profile 契约集合 */
export const profileContract = {
  get: oc
    .route({
      method: "GET",
      path: "/profile",
      summary: "当前用户资料（含偏好）",
      description:
        "获取当前登录用户的完整资料，含邮箱、角色、时区、语言偏好与头像等字段。权限：需登录（protectedSpec）。副作用：无（只读）。约束：仅返回本人资料。",
      successDescription: "当前用户资料对象响应",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .output(profileSchema)
    .errors(commonErrors),

  update: oc
    .route({
      method: "PATCH",
      path: "/profile",
      summary: "更新资料（姓名/bio/时区/locale/头像）",
      description:
        "部分更新当前用户资料，支持姓名、个人简介、时区、语言偏好与头像（仅允许 http(s) URL 或站点相对路径，禁止 dataURL）。权限：需登录（protectedSpec）。副作用：写操作，修改本人资料记录。约束：仅传可选字段；姓名 1-100 字符，bio ≤500，头像与时区长度受限。",
      successDescription: "更新后的用户资料对象响应",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .input(profileUpdateInputSchema)
    .output(profileSchema)
    .errors(commonErrors),

  changePassword: oc
    .route({
      method: "POST",
      path: "/profile/change-password",
      summary: "修改密码（需旧密码）",
      description:
        "凭旧密码校验后为当前用户设置新密码，防止会话窃取后重置凭据。权限：需登录（protectedSpec）。副作用：写操作，更新密码凭据。约束：新密码至少 8 位、至多 128 位；旧密码必须正确。",
      successDescription: "密码修改成功响应",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .input(changePasswordInputSchema)
    .output(successOutputSchema)
    .errors({
      ...commonErrors,
    }),

  // changeEmail 已移除（S2 多角色审查）：无邮件基础设施前官方 change-email 未启用，
  // 自建端点存在「会话窃取→换绑邮箱→接管账户」链（无密码/2FA 复核），
  // 与 UI 一并下线，待邮件通道就绪后走官方流程（docs/bug/多角色审查汇总.md S2）。

  sessions: oc
    .route({
      method: "GET",
      path: "/profile/sessions",
      summary: "我的会话列表（含设备/IP 维度）",
      description:
        "列出当前登录用户的所有活跃会话，含 IP 地址、User-Agent、创建/过期时间及是否为当前会话标记。权限：需登录（protectedSpec）。副作用：无（只读）。约束：仅本人会话。",
      successDescription: "本人会话列表响应",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .output(z.array(profileSessionSchema).describe("我的会话列表"))
    .errors(commonErrors),

  revokeSession: oc
    .route({
      method: "POST",
      path: "/profile/sessions/{id}/revoke",
      summary: "下线指定会话（禁止吊销当前会话）",
      description:
        "吊销当前用户指定的会话，实现远程下线其他设备。权限：需登录（protectedSpec）。副作用：写操作，删除目标会话记录。约束：仅可吊销本人会话，且禁止吊销当前会话。",
      successDescription: "会话吊销成功响应",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .input(idParamSchema)
    .output(successOutputSchema)
    .errors({
      ...commonErrors,
    }),

  delete: oc
    .route({
      method: "DELETE",
      successStatus: 204,
      path: "/profile",
      summary: "注销账号（软删除：禁用+匿名化）",
      description:
        "注销当前用户账号，执行软删除：禁用账号并匿名化个人信息，不物理删除行。权限：需登录（protectedSpec）。副作用：写操作，禁用并匿名化本人记录（审计可追溯）。约束：不可逆，注销后无法再以原身份登录。",
      successDescription: "无响应体（204）",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .errors(commonErrors),

  activities: oc
    .route({
      method: "GET",
      path: "/profile/activities",
      summary: "最近活动聚合（P2 预留）",
      description:
        "获取当前用户的最近活动聚合时间线（P2 规划项）。权限：需登录（protectedSpec）。副作用：无（只读）。约束：当前实现暂返回空数组，接口形态已预留。",
      successDescription: "最近活动数组响应（当前为空）",
      tags: ["profile"],
      spec: protectedSpec,
    })
    .output(z.array(z.unknown()).describe("最近活动聚合（P2 预留，暂返回空数组）"))
    .errors(commonErrors),
};
