/**
 * 管理员系统运行状态 Server Actions — 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/system.ts：鉴权（authMiddleware）、
 * 权限（status 需 status.view / version 需 system.view）、DB 连通性探测
 * （select 1）全部由 procedure 接管，本文件只做：
 *
 * - ORPCError → ActionResult 错误码映射（toActionResult 单点收敛）
 * - UI 组合逻辑（adminGetSystemStatus 拼装 system.status + system.version →
 *   SystemStatusData，A 契约不变：cache/buildTime/environment 字段仅 UI 面）
 * - P2-8 整壳超时熔断（procedure 探测挂起时 2.5s 内降级反馈）
 *
 * 错误映射表：UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / BAD_REQUEST /
 * RATE_LIMITED 原样透传，其余 ORPCError 归一 INTERNAL_ERROR。
 */
"use server";

import { serverClient } from "@/lib/api/orpc.server";
import { getVersionInfo } from "@/lib/version";

import { toActionResult, type ActionResult } from "./action-result";

/** 系统整体运行状态（与 oRPC 契约 systemStatusOutputSchema 的 status 对齐） */
export type SystemStatus = "ok" | "degraded" | "error";

/** 数据库探测结果 */
export interface SystemDatabaseStatus {
  /** 数据库连通性 */
  status: "ok" | "error";
  /** 探测查询延迟（毫秒） */
  latencyMs: number;
}

/** 缓存状态（尽力而为：基于代码事实描述，无法观测运行期命中率） */
export interface SystemCacheStatus {
  /** auth 会话请求级缓存（React.cache，见 src/lib/auth/cached-session.ts）是否启用 */
  sessionCacheEnabled: boolean;
  /** OAuth 提供方是否启用持久缓存（当前无缓存，每次请求实时读取 DB） */
  oauthProviderCached: boolean;
}

/** 系统运行状态 DTO（A09 状态页 UI 契约，字段不随 procedure 出参增减） */
export interface SystemStatusData {
  /** 整体运行状态 */
  status: SystemStatus;
  /** 应用版本 */
  version: string;
  /** 运行环境（NODE_ENV） */
  environment: string;
  /** 运行时长（秒） */
  uptime: number;
  /** 数据库详情 */
  database: SystemDatabaseStatus;
  /** 缓存状态 */
  cache: SystemCacheStatus;
  /** 构建时间（由 APP_BUILD_TIME 注入；未配置时为 null） */
  buildTime: string | null;
}

/** 整壳超时（P2-8：DB 挂起时状态页 10.3s 无反馈 → 2.5s 内降级） */
const STATUS_TIMEOUT_MS = 2500;

/** 缓存状态（代码事实：会话请求级缓存 + OAuth 提供方 60s TTL 缓存均启用） */
const CACHE_STATUS: SystemCacheStatus = {
  // getCachedSession 基于 React.cache 请求级缓存，同一请求内会话查询只执行一次
  sessionCacheEnabled: true,
  // getActiveOAuthProviders 带 60s TTL 进程缓存（ARCH-3，见 src/data/oauth-providers.ts）
  oauthProviderCached: true,
};

/**
 * 管理员获取系统运行状态（组合壳：serverClient.system.status + version）。
 *
 * procedure 的 status 只回探测四元组（status/version/uptime/database），
 * 状态页另需 environment/buildTime，此处追加 system.version 拼装为既有
 * SystemStatusData 形状（勿改字段名，页面按此消费）。
 *
 * P2-8：procedure 内 DB 探测无超时熔断，本壳对整条调用链 2.5s 计时，
 * 挂起时降级为 error DTO（版本元信息经本地 SSoT getVersionInfo 即时直读）。
 *
 * @returns 操作结果（data 为系统运行状态 DTO）
 */
export async function adminGetSystemStatus(): Promise<ActionResult<SystemStatusData>> {
  const startedAt = performance.now();
  const { promise: timedOut, resolve: triggerTimeout } = Promise.withResolvers<"timeout">();
  const timer = setTimeout(() => triggerTimeout("timeout"), STATUS_TIMEOUT_MS);
  try {
    const settled = await Promise.race([
      Promise.all([serverClient.system.status(), serverClient.system.version()]),
      timedOut,
    ]);
    if (settled === "timeout") {
      const info = getVersionInfo();
      return {
        ok: true,
        data: {
          status: "error",
          version: info.version,
          environment: info.environment,
          uptime: info.uptime,
          database: {
            status: "error",
            latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
          },
          cache: CACHE_STATUS,
          buildTime: info.buildTime,
        },
      };
    }
    const [status, info] = settled;
    return {
      ok: true,
      data: {
        status: status.status,
        version: status.version,
        environment: info.environment,
        uptime: status.uptime,
        database: status.database,
        cache: CACHE_STATUS,
        buildTime: info.buildTime,
      },
    };
  } catch (e) {
    return toActionResult(e, "查询失败");
  } finally {
    clearTimeout(timer);
  }
}
