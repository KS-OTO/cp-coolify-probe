/**
 * users 域 Schema 定义（W13-c 拆分：users.ts 超 500 行约束；W4 examples/id 随定义走）。
 *
 * 全部 schema 供 users.ts contract 引用；沿用原 import 依赖。
 */

/**
 * Users oRPC Contract（契约 §7.2.1）
 *
 * contract-first：先定义类型契约，procedure 实现后置。
 */
import { z } from "zod";

import { paginationInputSchema } from "@/server/schemas/common";

/** 用户 DTO（列表项） */
export const userListItemSchema = z
  .object({
    id: z
      .string()
      .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
      .describe("用户 ID"),
    name: z
      .string()
      .meta({ examples: ["张三"] })
      .describe("显示名称"),
    email: z
      .string()
      .nullable()
      .meta({ examples: ["zhangsan@example.com"] })
      .describe("邮箱（可能为 null，OAuth 用户）"),
    emailVerified: z
      .boolean()
      .meta({ examples: [true] })
      .describe("邮箱是否已验证"),
    // Phase 5：官方 phone-number 插件字段（仅管理员接口返回完整号码，UI 决定展示形态）
    phoneNumber: z
      .string()
      .nullable()
      .meta({ examples: ["18228523819"] })
      .describe("手机号（规范化仅数字；未绑定为 null）"),
    phoneNumberVerified: z
      .boolean()
      .meta({ examples: [true] })
      .describe("手机号是否已验证（未绑定恒为 false）"),
    role: z
      .string()
      .meta({ examples: ["normal-user"] })
      .describe("角色（目录精确匹配，如 admin/normal-user/自定义）"),
    banned: z
      .boolean()
      .meta({ examples: [false] })
      .describe("是否禁用（banned 存储载体）"),
    image: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("头像 URL"),
    lastLoginMethod: z
      .string()
      .nullable()
      .meta({ examples: ["email"] })
      .describe("最近登录方式"),
    // A-37：首登强制改密标记（users-admin 置位；列表徒标与登录拦截消费）
    mustChangePassword: z
      .boolean()
      .meta({ examples: [false] })
      .describe("是否需要首登强制改密（管理员代建/重置口令后置位）"),
    createdAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-15T08:30:00Z"] })
      .describe("注册时间"),
  })
  .meta({
    id: "UserListItem",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        name: "张三",
        email: "zhangsan@example.com",
        emailVerified: true,
        phoneNumber: "18228523819",
        phoneNumberVerified: true,
        role: "normal-user",
        banned: false,
        image: null,
        lastLoginMethod: "email",
        mustChangePassword: false,
        createdAt: "2026-01-15T08:30:00Z",
      },
    ],
  });

/** 用户列表行（身份 + APP 业务聚合；详情不复用此形状） */
export const userListRowSchema = userListItemSchema.extend({
  hasApp: z
    .boolean()
    .meta({ examples: [true] })
    .describe("是否存在任一 APP 业务痕迹（identityKind().app）"),
  activeDevices: z
    .number()
    .int()
    .nonnegative()
    .meta({ examples: [2] })
    .describe("活跃设备数"),
  totalDevices: z
    .number()
    .int()
    .nonnegative()
    .meta({ examples: [3] })
    .describe("未移除设备数"),
  policyStatus: z
    .enum(["active", "archived"])
    .nullable()
    .meta({ examples: ["active"] })
    .describe("防护配置状态（无配置为 null）"),
  consentGranted: z
    .number()
    .int()
    .nonnegative()
    .meta({ examples: [2] })
    .describe("已授权设备数"),
  consentRevoked: z
    .number()
    .int()
    .nonnegative()
    .meta({ examples: [1] })
    .describe("已撤回设备数"),
  consentUnset: z
    .number()
    .int()
    .nonnegative()
    .meta({ examples: [0] })
    .describe("未表态设备数"),
  lastAuthAt: z.iso
    .datetime()
    .nullable()
    .meta({ examples: ["2026-11-20T08:00:00.000Z"] })
    .describe("最近认证时间（从未认证为 null）"),
});

/** 用户详情 DTO */
export const userDetailSchema = userListItemSchema
  .extend({
    updatedAt: z.iso
      .datetime()
      .meta({ examples: ["2026-01-16T10:05:00Z"] })
      .describe("更新时间"),
    image: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("头像 URL（可能为 null，fallback 首字母展示）"),
    banReason: z
      .string()
      .nullable()
      .meta({ examples: [null] })
      .describe("禁用原因"),
    banExpires: z.iso
      .datetime()
      .nullable()
      .meta({ examples: [null] })
      .describe("禁用到期时间"),
    externalRole: z
      .string()
      .nullable()
      .meta({ examples: ["Developer"] })
      .describe("最近一次 OAuth 登录的外部角色名快照"),
    externalRoleProvider: z
      .string()
      .nullable()
      .meta({ examples: ["github"] })
      .describe("外部角色快照来源 providerId（多源归属）"),
    bio: z
      .string()
      .nullable()
      .meta({ examples: ["平台管理员"] })
      .describe("个人简介（未填写为 null）"),
    timezone: z
      .string()
      .nullable()
      .meta({ examples: ["Asia/Shanghai"] })
      .describe("时区偏好（IANA；未设置为 null）"),
    locale: z
      .string()
      .nullable()
      .meta({ examples: ["zh-CN"] })
      .describe("语言偏好（zh-CN/zh-HK/en；未设置为 null）"),
    twoFactorEnabled: z
      .boolean()
      .meta({ examples: [false] })
      .describe("是否已启用两步验证（twoFactor 插件字段）"),
  })
  .meta({
    id: "UserDetail",
    examples: [
      {
        id: "V1StGXR8_Z5jdHi6B-myT",
        name: "张三",
        email: "zhangsan@example.com",
        emailVerified: true,
        phoneNumber: "18228523819",
        phoneNumberVerified: true,
        role: "normal-user",
        banned: false,
        image: null,
        lastLoginMethod: "email",
        createdAt: "2026-01-15T08:30:00Z",
        updatedAt: "2026-01-16T10:05:00Z",
        banReason: null,
        banExpires: null,
        externalRole: "Developer",
        externalRoleProvider: "github",
        bio: "平台管理员",
        timezone: "Asia/Shanghai",
        locale: "zh-CN",
        twoFactorEnabled: false,
      },
    ],
  });

/** 用户列表查询入参 */
export const userListQuerySchema = paginationInputSchema.extend({
  keyword: z
    .string()
    .max(100)
    .optional()
    .meta({ examples: ["张三"] })
    .describe("搜索关键词（邮箱/姓名/手机号）"),
  // v2.2：role 多值筛选（支持预置 + 自定义角色）；URL query 单值兼容（preprocess 包数组）
  role: z
    .preprocess(
      (v) => (typeof v === "string" ? [v] : v),
      z.array(z.string().min(1).max(100)).optional(),
    )
    .meta({ examples: [["normal-user"]] })
    .describe("角色筛选（多值；兼容单值）"),
  banned: z
    .preprocess((v) => {
      // URL query 传 "true"/"false" 字符串；z.coerce.boolean("false")===true 是陷阱
      if (v === "true") return true;
      if (v === "false") return false;
      return v;
    }, z.boolean().optional())
    .meta({ examples: [false] })
    .describe("状态筛选（true=已禁用）"),
  loginMethod: z
    .string()
    .max(50)
    .optional()
    .meta({ examples: ["email"] })
    .describe("登录方式筛选（lastLoginMethod）"),
  // Phase 5：手机号维度筛选（URL query 传 "true"/"false" 字符串）
  phoneBound: z
    .preprocess((v) => {
      if (v === "true") return true;
      if (v === "false") return false;
      return v;
    }, z.boolean().optional())
    .meta({ examples: [true] })
    .describe("手机号绑定筛选（true=已绑定，false=未绑定）"),
  phoneVerified: z
    .preprocess((v) => {
      if (v === "true") return true;
      if (v === "false") return false;
      return v;
    }, z.boolean().optional())
    .meta({ examples: [true] })
    .describe("手机号验证筛选（true=已验证，false=已绑定但未验证）"),
  emailVerified: z
    .preprocess((v) => {
      if (v === "true") return true;
      if (v === "false") return false;
      return v;
    }, z.boolean().optional())
    .meta({ examples: [false] })
    .describe("邮箱验证筛选（true=已验证，false=待邮箱验证）"),
  kind: z
    .enum(["all", "staff", "app"])
    .optional()
    .meta({ examples: ["app"] })
    .describe("身份类型（staff=可进后台；app=有 APP 业务痕迹）"),
  devices: z
    .enum(["any", "none", "active"])
    .optional()
    .meta({ examples: ["active"] })
    .describe("设备筛选（active=有活跃设备；none=无设备）"),
  policy: z
    .enum(["active", "archived", "none"])
    .optional()
    .meta({ examples: ["none"] })
    .describe("防护配置筛选（none=无配置）"),
  consent: z
    .enum(["granted", "revoked", "none"])
    .optional()
    .meta({ examples: ["revoked"] })
    .describe("统计同意筛选（none=无授权/撤回记录）"),
  lastAuthFrom: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-11-01T00:00:00Z"] })
    .describe("最近认证时间下界（含）"),
  lastAuthTo: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-11-27T00:00:00Z"] })
    .describe("最近认证时间上界（含）"),
  createdFrom: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-11-01T00:00:00Z"] })
    .describe("建档时间下界（含）"),
  createdTo: z.iso
    .datetime()
    .optional()
    .meta({ examples: ["2026-11-27T00:00:00Z"] })
    .describe("建档时间上界（含）"),
});

/** 用户列表响应 */
export const userListOutputSchema = z
  .object({
    items: z.array(userListRowSchema).describe("用户列表"),
    total: z.number().int().nonnegative().describe("总条数"),
    page: z.number().int().positive().describe("当前页"),
    pageSize: z.number().int().positive().describe("每页条数"),
  })
  .describe("用户分页列表响应");

/** 创建用户入参（admin 代建） */
export const userCreateInputSchema = z.object({
  name: z
    .string()
    .min(1)
    .max(100)
    .meta({ examples: ["张三"] })
    .describe("姓名"),
  email: z
    .email()
    .meta({ examples: ["zhangsan@example.com"] })
    .describe("邮箱"),
  password: z
    .string()
    .min(8)
    .max(128)
    .meta({ examples: ["Passw0rd!2026"] })
    .describe("初始密码"),
  // v2.2：默认角色 'normal-user'（契约 §2.1）；目录白名单在 procedure 层经 getRoleByName 校验
  role: z
    .string()
    .min(1)
    .max(100)
    .default("normal-user")
    .meta({ examples: ["normal-user"] })
    .describe("角色（目录精确匹配）"),
});

/** 更新用户入参 */
export const userUpdateInputSchema = z.object({
  id: z
    .string()
    .min(1)
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
    .describe("用户 ID"),
  name: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .meta({ examples: ["张三"] })
    .describe("姓名"),
  role: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .meta({ examples: ["normal-user"] })
    .describe("角色（目录精确匹配）"),
});

/** 设置状态入参 */
export const setUserStatusInputSchema = z.object({
  id: z
    .string()
    .min(1)
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
    .describe("用户 ID"),
  disabled: z
    .boolean()
    .meta({ examples: [true] })
    .describe("禁用状态（true=禁用，false=启用）"),
  reason: z
    .string()
    .max(256)
    .optional()
    .meta({ examples: ["违规发言，临时禁用 7 天"] })
    .describe("禁用原因（≤256；`banReason` 的兼容别名）"),
  banReason: z
    .string()
    .max(256)
    .optional()
    .meta({ examples: ["违规发言"] })
    .describe("封禁原因（≤256；与官方 admin banUser 同口径，优先于 reason）"),
  banExpiresIn: z
    .number()
    .int()
    .positive()
    .max(31_536_000)
    .optional()
    .meta({ examples: [604800] })
    .describe("封禁时长（秒，正整数，≤31536000=365 天）；缺省为永久封禁"),
});

/**
 * 会话吊销入参（管理员视角）。
 *
 * @remarks 只传会话 ID（非令牌）：令牌仅由服务端在 `auth.api.listUserSessions`
 * 返回体中持有，绝不进入 HTTP 响应/客户端状态。
 */
export const userSessionParamSchema = z.object({
  id: z
    .string()
    .min(1)
    .meta({ examples: ["V1StGXR8_Z5jdHi6B-myT"] })
    .describe("目标用户 ID"),
  sessionId: z
    .string()
    .min(1)
    .meta({ examples: ["8fKd02mQHwNvXyZa1BcDe"] })
    .describe("会话 ID"),
});

/** Admin 工作台统计 */
export const userDashboardStatsSchema = z
  .object({
    totalUsers: z
      .number()
      .int()
      .nonnegative()
      .meta({ examples: [128] })
      .describe("用户总数"),
    activeUsers: z
      .number()
      .int()
      .nonnegative()
      .meta({ examples: [96] })
      .describe("活跃用户数（未禁用）"),
    totalRoles: z
      .number()
      .int()
      .nonnegative()
      .meta({ examples: [5] })
      .describe("角色数"),
    totalOrganizations: z
      .number()
      .int()
      .nonnegative()
      .meta({ examples: [3] })
      .describe("组织数"),
  })
  .meta({ examples: [{ totalUsers: 128, activeUsers: 96, totalRoles: 5, totalOrganizations: 3 }] });

/** Users 契约集合 */
