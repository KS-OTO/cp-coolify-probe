import { APIError } from "better-auth";

/**
 * Profile oRPC Procedure 实现（契约 §7.2.7）。
 *
 * 仅本人作用域：所有操作按会话 userId 过滤（水平越权 → 404 模糊）。
 * 注销语义（P0-2）：软删除 = 禁用 + 匿名化（softDeleteUser），不物理删行。
 * 业务错误码（契约 §9.2）：PASSWORD_INCORRECT(400) / EMAIL_CHANGE_CONFLICT(409) /
 * SESSION_REVOKE_SELF(403)。
 *
 * DAL 采用 handler 内动态 import（沿用 users.ts 范式）：与 middlewares /
 * config 一致的延迟加载，避免 procedure 模块与 DB 链静态耦合（测试友好，
 * 同 src/lib/auth/config.ts 中 loadOAuthProviders 的说明）。
 */
import { implement } from "@orpc/server";

import type { Context } from "@/server/context";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { profileContract } from "@/server/contracts/profile";
import { errorFactories } from "@/server/errors";
import {
  auditWriteMiddleware,
  authMiddleware,
  checkSensitiveRateLimit,
  requireAuthMiddleware,
  requireSessionAuth,
} from "@/server/middlewares";

/** Profile DTO → 契约输出（Date → ISO 字符串，role 归一为枚举） */
function toProfileOutput(profile: {
  id: string;
  name: string;
  email: string | null;
  emailVerified: boolean;
  image: string | null;
  bio: string | null;
  timezone: string | null;
  locale: string | null;
  role: string;
  createdAt: Date;
}) {
  return {
    id: profile.id,
    name: profile.name,
    email: profile.email,
    emailVerified: profile.emailVerified,
    image: profile.image,
    bio: profile.bio,
    timezone: profile.timezone,
    locale: profile.locale,
    role: profile.role === "admin" ? "admin" : "user",
    createdAt: profile.createdAt.toISOString(),
  };
}

/** 请求期加载认证实例，避免 OpenAPI 路由发现阶段初始化数据库适配器。 */
async function getAuth() {
  return (await import("@/lib/auth")).auth;
}

/**
 * 判断 better-auth APIError 是否为未认证。
 *
 * @remarks
 * better-auth 1.7 的 `APIError.status` 为 HTTPStatus 枚举字符串（"UNAUTHORIZED"），
 * 数字 401 位于 `statusCode`——双形态兼容判断（API Key 通道按契约 §8.2 归一为 401）。
 */
function isUnauthorizedAuthError(error: unknown): boolean {
  return (
    error instanceof APIError &&
    (error.statusCode === 401 || error.status === "UNAUTHORIZED" || error.status === 401)
  );
}

/**
 * 资料更新入参是否为空（契约：全字段可选，空对象 = 合法 no-op）。
 */
function isNoopProfileUpdate(input: {
  name?: string | undefined;
  bio?: string | undefined;
  image?: string | undefined;
  timezone?: string | undefined;
  locale?: string | undefined;
}): boolean {
  return Object.values(input).every((v) => v === undefined);
}

/**
 * 构造 better-auth updateUser 的 body（仅含显式提供的字段）。
 */
function buildUpdateBody(input: {
  name?: string | undefined;
  bio?: string | undefined;
  image?: string | undefined;
  timezone?: string | undefined;
  locale?: string | undefined;
}): Record<string, string> {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.bio !== undefined ? { bio: input.bio } : {}),
    ...(input.image !== undefined ? { image: input.image } : {}),
    ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
    ...(input.locale !== undefined ? { locale: input.locale } : {}),
  };
}

/** 从请求 headers 解析当前会话 id（API Key 通道无会话 → ""，isCurrent 全 false） */
async function getCurrentSessionId(headers: Context["headers"]): Promise<string> {
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers });
  return session?.session.id ?? "";
}

/** Profile 契约实现基座（注入 context + 认证 + 写操作审计中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(profileContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * Profile 契约实现（全部 procedure 仅需登录，无独立权限点）。
 */
export const profile = impl.router({
  get: proc.get.use(requireAuthMiddleware).handler(async ({ context }) => {
    const { getProfile } = await import("@/data/profile");
    const user = await getProfile(context.user!.id);
    if (!user) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    return toProfileOutput(user);
  }),

  update: proc.update.use(requireAuthMiddleware).handler(async ({ input, context }) => {
    const auth = await getAuth();
    const { getProfile } = await import("@/data/profile");
    const userId = context.user!.id;
    const user = await getProfile(userId);
    if (!user) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    // 契约：全字段可选——空对象为合法 no-op，短路返回当前资料（空 body 直打
    // updateUser 会触发 better-auth 内部错误）
    if (isNoopProfileUpdate(input)) {
      return toProfileOutput(user);
    }
    // S8 多角色审查：统一走 better-auth updateUser——user.update.before
    // （image 协议白名单/name/bio 长度）与 databaseHooks 审计在两条通道
    // （官方 UI / oRPC）口径一致；此前直写 DAL 绕过全部校验与审计
    try {
      await auth.api.updateUser({
        body: buildUpdateBody(input),
        headers: context.headers,
      });
    } catch (error) {
      if (isUnauthorizedAuthError(error)) {
        throw new errorFactories.UNAUTHORIZED({ message: "请先登录" });
      }
      throw error;
    }
    const updated = await getProfile(userId);
    if (!updated) {
      throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
    }
    return toProfileOutput(updated);
  }),

  changePassword: proc.changePassword
    .use(requireAuthMiddleware)
    .use(requireSessionAuth)
    .handler(async ({ input, context }) => {
      const auth = await getAuth();
      // S3：敏感凭证操作专用限流（3 次/10s/IP，对齐 better-auth 原生端点口径）
      await checkSensitiveRateLimit(context.ip, context.resHeaders);
      try {
        await auth.api.changePassword({
          body: {
            currentPassword: input.oldPassword,
            newPassword: input.newPassword,
            // S3：改密后吊销其他设备会话（当前会话由 better-auth 保留，
            // 被窃的旧会话 Cookie 全部失效——与官方 UI 组件口径一致）
            revokeOtherSessions: true,
          },
          headers: context.headers,
        });
      } catch (error) {
        // better-auth 1.7：APIError.status 为 HTTPStatus 枚举字符串，数字在 statusCode
        if (
          error instanceof APIError &&
          (error.statusCode === 400 || error.status === "BAD_REQUEST" || error.status === 400)
        ) {
          // INVALID_PASSWORD / CREDENTIAL_ACCOUNT_NOT_FOUND → 业务错误 PASSWORD_INCORRECT
          throw new errorFactories.PASSWORD_INCORRECT({ message: "当前密码错误" });
        }
        if (isUnauthorizedAuthError(error)) {
          // 无会话（如 API Key 通道）→ 密码类操作要求会话通道（契约 §8.2）
          throw new errorFactories.UNAUTHORIZED({ message: "请先登录" });
        }
        throw error;
      }
      return { ok: true };
    }),

  // changeEmail 已移除（S2）：无邮件基础设施前官方 change-email 未启用，
  // 自建端点存在「会话窃取→换绑邮箱→接管账户」链，与 UI 一并下线。

  sessions: proc.sessions
    .use(requireAuthMiddleware)
    .use(requireSessionAuth)
    .handler(async ({ context }) => {
      const [{ listProfileSessions }, currentSessionId] = await Promise.all([
        import("@/data/profile"),
        getCurrentSessionId(context.headers),
      ]);
      const rows = await listProfileSessions(context.user!.id, currentSessionId);
      return rows.map((s) => ({
        id: s.id,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        isCurrent: s.isCurrent,
      }));
    }),

  revokeSession: proc.revokeSession
    .use(requireAuthMiddleware)
    .use(requireSessionAuth)
    .handler(async ({ input, context }) => {
      const { revokeProfileSession } = await import("@/data/profile");
      const userId = context.user!.id;
      const currentSessionId = await getCurrentSessionId(context.headers);
      // 禁止吊销当前会话（契约 §7.2.7：SESSION_REVOKE_SELF）
      if (input.id === currentSessionId) {
        throw new errorFactories.SESSION_REVOKE_SELF({ message: "不能吊销当前会话" });
      }
      const ok = await revokeProfileSession(input.id, userId);
      if (!ok) {
        // 越权 / 不存在统一 404 模糊（不泄露资源存在性）
        throw new errorFactories.NOT_FOUND({ message: "会话不存在" });
      }
      return { ok: true };
    }),

  delete: proc.delete
    .use(requireAuthMiddleware)
    .use(requireSessionAuth)
    .handler(async ({ context }) => {
      // P1-8 修复：admin 角色服务端拒绝自助注销（契约 P1-33 注记仅 UI 隐藏不足，
      // 唯一管理员防自锁/防误删）
      if (context.user!.role === "admin") {
        throw new errorFactories.FORBIDDEN({ message: "管理员账号不可自助注销" });
      }
      const { softDeleteUser } = await import("@/data/users");
      const ok = await softDeleteUser(context.user!.id);
      if (!ok) {
        throw new errorFactories.NOT_FOUND({ message: "用户不存在" });
      }
    }),

  activities: proc.activities.use(requireAuthMiddleware).handler(async () => {
    // P2 预留：最近活动聚合暂返回空数组（契约 §7.2.7）
    return [];
  }),
});
