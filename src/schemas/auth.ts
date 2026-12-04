import { z } from "zod";

import { PaginationSchema } from "./common";

/**
 * 认证相关 schema
 *
 * @remarks
 * 用于 better-auth + Casdoor OIDC 相关的输入验证。
 * v2.1.1 起登录/注册流程由 better-auth + @better-auth-ui 接管，
 * 旧登录/密码重置 schema（含任意 URL callbackURL 的开放重定向风险）已移除。
 * v2.2：资料/密码更新由 better-auth-ui 官方组件直连 better-auth API，
 * UpdateProfileSchema / ChangePasswordSchema 及其 Server Action 已删除
 * （审计下沉 databaseHooks.user.update，见 src/lib/auth/config.ts）。
 */

/** API Key 创建 */
export const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(50).describe("Key 名称"),
  expiresAt: z.iso.datetime().optional().describe("过期时间（ISO 日期时间，可选）"),
});

/** API Key ID */
export const ApiKeyIdSchema = z.object({
  id: z.string().min(1).describe("API Key ID"),
});

/** Admin API Key 列表查询参数 */
export const AdminListApiKeysSchema = PaginationSchema.extend({
  search: z.string().max(100).optional().describe("搜索关键词（匹配用户名/邮箱/Key 名称/前缀）"),
});
