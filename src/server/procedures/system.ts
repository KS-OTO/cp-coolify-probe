/**
 * System oRPC Procedure 实现（契约 §7.2.10）。
 *
 * health 公开（无敏感信息）；status 需 `status.view`；version 需 `system.view`
 * （版本号经唯一读取点 src/lib/version.ts 获取，来源 version.json）；
 * settings 读写 system_settings 键值表（§12.1），表未在 src/db/schema 落地
 * 前返回空键值表 / ok（P2 落地后接真实读写）。
 *
 * DAL 采用 handler 内动态 import（沿用 users.ts 范式）：与 middlewares /
 * config 一致的延迟加载，避免 procedure 模块与 DB 链静态耦合（测试友好，
 * 同 src/lib/auth/config.ts 中 loadOAuthProviders 的说明）。
 */
import { implement } from "@orpc/server";

import { APP_VERSION, getVersionInfo } from "@/lib/version";
import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { systemContract } from "@/server/contracts/system";
import { auditWriteMiddleware, authMiddleware, requirePermission } from "@/server/middlewares";

/** DB 连通性探测（select 1；失败返回 false，不抛出） */
async function probeDatabase(): Promise<boolean> {
  try {
    const [{ db }, { sql }] = await Promise.all([import("@/db"), import("drizzle-orm")]);
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

/** System 契约实现基座（注入 context + 认证中间件；health 公开不受影响） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(systemContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * System 契约实现。
 *
 * health 不挂任何权限中间件（公开端点）；status / settings 按权限点保护。
 */
export const system = impl.router({
  health: impl.health.handler(async () => {
    const dbOk = await probeDatabase();
    return {
      status: "ok",
      version: APP_VERSION,
      uptime: Math.floor(process.uptime()),
      db: dbOk ? "ok" : "error",
    };
  }),

  status: proc.status.use(requirePermission()).handler(async () => {
    const startedAt = performance.now();
    const dbOk = await probeDatabase();
    const latencyMs = dbOk ? Math.max(0, Math.round(performance.now() - startedAt)) : 0;
    return {
      status: dbOk ? "ok" : "error",
      version: APP_VERSION,
      uptime: Math.floor(process.uptime()),
      database: {
        status: dbOk ? "ok" : "error",
        latencyMs,
      },
    };
  }),

  version: proc.version.use(requirePermission()).handler(() => getVersionInfo()),

  // #128（W13-c 后续）：中间件只经叶子基座 `proc` 注入一次，`.router()` 一律由
  // 无中间件基座 `impl` 构建——oRPC 的 augmentContractRouter 会在每层 router 构建
  // 时把基座中间件队列递归合并进所有叶子，路由嵌套 N 层即重复应用 N+1 次
  // （历史上 W13-c「显式子 router 修复双写」的机制描述不准确：显式子 router 仍是
  // 3 层嵌套=3 条重复审计，真正根治见 #128 的双基座模式）
  settings: impl.settings.router({
    get: proc.settings.get.use(requirePermission()).handler(async () => {
      // 契约 §12.1：system_settings 键值表（v2.1 落地），真实读取
      const [{ getAllSettings }, { CAPTCHA_SETTING_KEYS }] = await Promise.all([
        import("@/data/system-settings"),
        import("@/lib/auth/captcha-config"),
      ]);
      const record = await getAllSettings();
      // 密钥密文永不离开服务端：只回传「已配置」标记，避免只读管理员离线解密
      if (record[CAPTCHA_SETTING_KEYS.secretEncrypted]) {
        record[CAPTCHA_SETTING_KEYS.secretConfigured] = "true";
      }
      for (const key of Object.keys(record)) {
        if (key.endsWith("_encrypted")) delete record[key];
      }
      return record;
    }),

    update: proc.settings.update.use(requirePermission()).handler(async ({ input, context }) => {
      // 契约 §12.1：system_settings 键值表（v2.1 落地），真实持久化
      const { updateSettings } = await import("@/data/system-settings");
      await updateSettings(input.settings, context.user?.id);
      // 实例级配置（captcha 等）在 auth 创建时固化：任何写入方（管理页/API）
      // 都使实例失效，下个请求按新配置重建（无需重启进程）。
      const { invalidateAuthInstanceCache } = await import("@/lib/auth/instance-invalidate");
      invalidateAuthInstanceCache();
      // captcha 设置另有 60s TTL 缓存 + 「实际装配」快照：只清实例会让重建
      // 读到旧配置（管理员已点保存、登录页仍无控件且服务端不强制）。
      const { invalidateCaptchaSettingsCache } = await import("@/lib/auth/captcha-settings");
      invalidateCaptchaSettingsCache();
      const { clearTwoFactorPolicyCache } = await import("@/lib/auth/two-factor-policy");
      clearTwoFactorPolicyCache();
      return { ok: true };
    }),
  }),
});
