/**
 * better-auth 服务端实例
 *
 * - 集成 Drizzle Adapter（数据库 = PostgreSQL）
 * - 通过 genericOAuth 插件动态加载 OAuth 提供方（来源：DB > 环境变量 fallback）
 * - 启用 Email + Password 作为备选登录方式
 * - 启用 admin 插件（角色管理 / 封禁 / 模拟）
 * - 启用 last-login-method 插件（追踪最近登录方式）
 *
 * @remarks
 * - auth.api.getSession({ headers }) 是获取当前会话的统一入口
 * - OAuth 提供方唯一来源：DB `oauth_providers` 表（通用 OIDC/OAuth；Casdoor 已废止，不再作为入口
 *   或可选上游；不再读取 `CASDOOR_*` 环境变量）
 * - admin 插件的 role 字段复用 users 表的 role 列（不重复创建）
 * - 配置构建与 OAuth 加载逻辑见 config.ts（纯函数，可独立测试）
 * - **实例缓存**：auth 实例（含 OAuth 提供方加载与解密）整体缓存于 globalThis，
 *   避免 dev 模式下 Turbopack 重求值模块时每请求重建 betterAuth 并重复
 *   查询/解密 oauth_providers；生产环境模块只加载一次，缓存同样生效。
 *   配置变更需重启进程生效（与"动态 OAuth 需重启"一致）。
 * - **A-61（P2）OAuth 提供方配置生效通道（裁决记录）**：`export const auth` 为
 *   进程级 const 绑定，实例内 genericOAuth 配置在构造期固化——进程内
 *   `reloadOAuthProviders()` 无法让已持有 `auth` 引用的模块看到新实例，
 *   属伪热更新。选定通道 = **管理端保存后提示「需滚动重启生效」+ 部署滚动重启**
 *   （提示文案归 W2/W7 管理端；部署 runbook 归 W0/发布检查单）。多实例滚动
 *   期间新旧提供方并存为已接受残余风险（禁用提供方短暂仍可登录，02-arch V-5）。
 */
import "server-only";
import { betterAuth } from "better-auth/minimal";

import { createAuthEmailEventWriter } from "@/data/email";
import { db, getCurrentAuthTransaction } from "@/db";
import { asRecord } from "@/lib/json";
import { nonEmpty } from "@/lib/text";

import { isEmailDeliveryReady } from "./capabilities";
import { captchaSettingsFingerprint, loadCaptchaSettings } from "./captcha-settings";
import { buildAuthOptions, loadOAuthProviders } from "./config";
import { createAuthEmailOutboxInsert } from "./email-outbox";
import { getOrCreateGlobalPromise } from "./instance-cache";
import { buildPhoneNumberOptions } from "./phone-number-plugin-config";
import { loadAuthPolicy } from "./policy";
import { assertAuthStartupConfig } from "./startup-config";

const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
const isProduction = process.env.NODE_ENV === "production";
const betterAuthUrl = process.env.BETTER_AUTH_URL ?? (isProduction ? "" : "http://localhost:3000");

assertAuthStartupConfig(process.env);

// ─── 初始化 better-auth（进程级单例） ─────────────────────────

/**
 * 构建并缓存 auth 实例（含 OAuth 提供方加载与解密）。
 *
 * 原子 Promise 缓存（ARCH-3）：getOrCreateGlobalPromise 同步回填 Promise，
 * 并发请求共享同一次构建；dev 下 Turbopack 模块重求值仍可能跨请求重建
 * （框架行为），同请求内与并发窗口内已收敛。
 *
 * @returns auth 实例 Promise（全局单例）
 */
async function getAuthInstance(): Promise<ReturnType<typeof betterAuth>> {
  // 顶部检查保证启动即失败；此处为闭包内类型收窄（TS 对模块级变量不保留收窄）
  if (!betterAuthSecret) {
    throw new Error("BETTER_AUTH_SECRET is not set. Check your .env.local file.");
  }
  // 审计 F8：captcha 选项在实例构建时固化，而 invalidateAuthInstanceCache() 只作用于
  // 处理管理端保存的那个进程；多副本部署下其他进程靠配置指纹自愈（≤60s 缓存窗口）。
  const captchaSettings = await loadCaptchaSettings();
  const slot = asRecord(globalThis);
  const fingerprint = captchaSettingsFingerprint(captchaSettings);
  if (
    slot.__authCaptchaFingerprint !== undefined &&
    slot.__authCaptchaFingerprint !== fingerprint
  ) {
    delete slot.__authInstance;
  }
  slot.__authCaptchaFingerprint = fingerprint;
  return getOrCreateGlobalPromise("__authInstance", async () => {
    const [oauthProviders, policy, emailDeliveryReady, siteName] = await Promise.all([
      getOrCreateGlobalPromise("__authOAuthProviders", () => loadOAuthProviders()),
      loadAuthPolicy(),
      isEmailDeliveryReady(),
      import("@/data/system-settings")
        .then(({ getSetting }) => getSetting("site.name"))
        .catch(() => null),
    ]);
    const authInstance = betterAuth(
      buildAuthOptions({
        secret: betterAuthSecret,
        url: betterAuthUrl,
        oauthProviders,
        // 人机验证：管理端可配（system_settings），实例创建时固化；
        // 管理端保存后调用 invalidateAuthInstanceCache() 重建实例
        captcha: captchaSettings,
        policy,
        emailDeliveryReady,
        appName: nonEmpty(siteName?.trim(), "Open Template Base"),
        // 邮件第二因子仅在真实可投递时注册（与 capabilities.twoFactorMethods 同源）
        twoFactorOtpEnabled: emailDeliveryReady,
        // 手机号/短信：sendOTP 每次调用读启用通道，这里只装配选项
        phoneNumberOptions: await buildPhoneNumberOptions(),
        // issue #77：邮件 Outbox 写入与「请求级事务上下文」解耦——有事务走
        // 同事务原子写（sign-up 等既有语义不变），无事务（reset-password /
        // forget-password 的通知回调）降级连接池独立写，失败观测后吞掉，
        // 不再令 reset-password 端点 500。策略细节见 ./email-outbox.ts
        emailOutbox: {
          insert: createAuthEmailOutboxInsert({
            getTransaction: getCurrentAuthTransaction,
            createWriter: createAuthEmailEventWriter,
            standaloneWriter: createAuthEmailEventWriter(db),
          }),
        },
      }),
    );
    return authInstance;
  });
}

export { invalidateAuthInstanceCache } from "./instance-invalidate";

/**
 * 获取 better-auth 实例（动态读取缓存槽）。
 *
 * **不要**在模块顶层固化实例引用：管理端修改 captcha 等实例级配置后
 * `invalidateAuthInstanceCache()` 会清槽，下一次调用在此重建。
 *
 * @returns 进程级单例（Promise 级缓存，并发共享）
 */
export function getAuth(): ReturnType<typeof getAuthInstance> {
  return getAuthInstance();
}

/**
 * 兼容导出：内部服务端调用（auth.api.*）使用。
 *
 * @remarks 这是**首次构建**的实例引用；`/api/auth/**` HTTP 路由使用
 * {@link getAuth} 动态解析，因此管理端修改 captcha 后 HTTP 端点即时生效。
 * 内部调用不消费 captcha，保持旧引用可接受（避免改动十余处调用点与测试 mock）。
 */
export const auth = await getAuthInstance();

/** better-auth 实例类型（供 oRPC context / 中间件复用） */
export type Auth = typeof auth;
