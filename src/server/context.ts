import type { headers as nextHeaders } from "next/headers";

import type { ResponseHeadersHandlerPluginContext } from "@orpc/server/plugins";

/**
 * oRPC 服务端上下文（v2.1：支持双通道认证）。
 *
 * 封装请求上下文，包含 headers / user（会话或 API Key 解析）/
 * authType / requestId / ip，供所有 procedure 和 middleware 使用。
 */
import type { Principal } from "@/server/auth/principal";

/** 认证通道类型（契约 §8 双通道） */
export type AuthType = "session" | "api-key" | "none";

/** 已认证用户信息 */
export interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  role: string;
}

/** oRPC 上下文类型（W7：resHeaders 由 ResponseHeadersHandlerPlugin 注入，直调场景 undefined 安全跳过） */
export interface Context extends ResponseHeadersHandlerPluginContext {
  /** 当前请求 headers */
  headers: Awaited<ReturnType<typeof nextHeaders>>;
  /** 当前认证用户（未认证为 null） */
  user: AuthUser | null;
  /** 认证通道：session / api-key / none */
  authType: AuthType;
  /**
   * API Key 通道的权限子集（A-15 二次收敛；session 通道为 undefined）。
   * `null` = Key 未声明子集 → **不放行任何权限点**（fail-closed）。
   * 来源：插件 verifyApiKey 返回的 `apikey.permissions`。
   */
  keyPermissions?: Record<string, string[]> | null;
  /** API Key 配置（default / organization；session 通道 undefined） */
  apiKeyConfigId?: string;
  /** 组织 Key 的 orgId（仅 api-key + organization） */
  apiKeyOrganizationId?: string;
  /** 请求 ID（用于日志追踪；裸 UUIDv7，信封 body 带 `req_` 前缀） */
  requestId: string;
  /** 链路 ID（32 hex，与 requestId 同源；缺失时由请求 ID 派生） */
  traceId?: string;
  /** 按端点 `x-auth` 声明解析出的主体（P0 仅 admin-session / none） */
  principal?: Principal;
  ip: string;
  /** 请求中止信号（TimeoutHandlerPlugin 触发；协作者可主动 throwIfAborted） */
  signal?: AbortSignal;
}
