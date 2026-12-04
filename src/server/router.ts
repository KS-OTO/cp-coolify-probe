/**
 * oRPC 路由聚合（v2.1）
 *
 * - 在此集中注册所有 procedure
 * - 类型供客户端 / OpenAPI 生成使用
 * - 路由挂载在 src/app/api/rpc/[[...rest]]/route.ts
 */
import { os } from "@orpc/server";

import { internalAdminRouter } from "@/extensions/admin-router";
import type { Context } from "@/server/context";
import { apiKeys } from "@/server/procedures/api-keys";
import { audit } from "@/server/procedures/audit";
import { content } from "@/server/procedures/content";
import { email } from "@/server/procedures/email";
import { notifications } from "@/server/procedures/notifications";
import { oauth } from "@/server/procedures/oauth";
import { organizationApi } from "@/server/procedures/organization-api";
import { organizations } from "@/server/procedures/organizations";
import { profile } from "@/server/procedures/profile";
import { roles } from "@/server/procedures/roles";
import { sms } from "@/server/procedures/sms";
import { system } from "@/server/procedures/system";
import { users } from "@/server/procedures/users";

/**
 * 顶层 oRPC 路由（全部 procedure 聚合）。
 */
export const router = os.$context<Context>().router({
  users,
  roles,
  organizations,
  organizationApi,
  oauth,
  audit,
  apiKeys,
  profile,
  notifications,
  system,
  sms,
  email,
  content,
  // 内部层扩展（边界层接线；导出面占位为空路由表，见治理方案 §4.5.3）
  ...internalAdminRouter,
});

/** Router 类型（供客户端推断） */
export type Router = typeof router;
