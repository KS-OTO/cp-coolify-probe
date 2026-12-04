/**
 * 登录/注册/管理面策略守卫（契约 v2.2 C11 + W1 重构流）。
 *
 * hooks.before 对**全部** auth 端点执行（无 matcher 属性，源码实证），
 * 按 ctx.path 自过滤：
 * - `/sign-in/email`：角色禁用拦截（防枚举模糊错误）
 * - `/sign-up*`：注册熔断 + 注册标识校验
 * - `/sign-in/magic-link`：注册熔断下的未知邮箱发信拦截（A-03）
 * - `/admin/*`：端点白名单（A-17，默认拒绝）
 *
 * 另有 databaseHooks 装配守卫：
 * - `signUpGuardUserCreateBefore`：`user.create.before` 注册兜底（A-03）
 * - `buildTwoFactorChannelGuardBefore`：magic-link/OAuth 的 2FA 通道阻断（A-05）
 *
 * 防枚举语义（审查 P1-3）：
 * - 未知邮箱：不拦截，交由密码验证自然失败（端点返回 INVALID_EMAIL_OR_PASSWORD）
 * - 角色禁用：抛**与密码验证失败完全一致**的错误（同 code/message）→ 客户端不可区分
 * - email lower-case 归一（better-auth 存储小写）
 * - 真实原因（ROLE_DISABLED）仅入审计日志（红线 3/5）
 */
import { APIError } from "better-auth";

import { readHookPath, readHookRequest } from "@/lib/auth/hook-path";
import { assertLoginMethodAllowed } from "@/lib/auth/login-method-guard";
import { assertSsoRegisterAllowed } from "@/lib/auth/sso-register-guard";
import { asRecord, jsonObject } from "@/lib/json";
import { resolveClientIp } from "@/lib/utils/ip";

// re-export 保持 config.ts / 测试的既有 import 路径（实现见 hook-path.ts 叶子模块）
export { readHookPath } from "@/lib/auth/hook-path";

/** 与 better-auth 密码验证失败一致的模糊错误（防邮箱枚举） */
const INVALID_CREDENTIALS = {
  code: "INVALID_EMAIL_OR_PASSWORD",
  message: "Invalid email or password",
};

/** 从请求头解析客户端 IP（统一 helper；校验 IPv4-mapped 前缀与非法值，OCR-M1） */
function resolveRequestIp(request: Request | null | undefined): string | undefined {
  return resolveClientIp(request?.headers ?? null) ?? undefined;
}

/** /sign-in/email 分支：角色禁用拦截（防枚举：未知邮箱交由密码验证自然失败） */
async function handleSignInEmailGuard(ctx: {
  body?: unknown;
  request?: Request | undefined;
}): Promise<void> {
  const body = jsonObject(ctx.body);
  const email = typeof body?.email === "string" ? body.email.toLowerCase() : null;
  if (!email) return;

  const { getUserEmailRoleStatus } = await import("@/data/users");

  const user = await getUserEmailRoleStatus(email);
  if (!user) return; // 未知邮箱：交由密码验证自然失败
  if (!(user.roleEnabled ?? true)) {
    await rejectDisabledRole(email, ctx.request);
  }
}

/** 角色禁用：写审计后返回模糊凭据错误（不区分账号是否存在）。 */
async function rejectDisabledRole(
  email: string | undefined,
  request: Request | undefined,
): Promise<never> {
  try {
    const { insertLoginLog } = await import("@/data/audit-logs");
    await insertLoginLog({
      email,
      ip: resolveRequestIp(request),
      userAgent: request?.headers.get("user-agent") ?? undefined,
      result: "error",
      failReason: "ROLE_DISABLED",
    });
  } catch {
    // 审计失败不阻断拒绝
  }
  throw new APIError("UNAUTHORIZED", INVALID_CREDENTIALS);
}

/**
 * user.deleteUser.beforeDelete 守卫（契约 v2.2 §3.3，红蓝对抗 P1-2~4 修复）。
 *
 * 端点内执行（session 已就绪），在密码验证之后、删除之前：
 * - admin 自删 → 403（红线 6：防唯一 admin 自删平台锁定）
 * - OAuth-only（无 credential 账号）→ 403 DELETION_NOT_AVAILABLE（无邮件通道 fail-closed，红线 12）
 *
 * @returns beforeDelete 钩子
 */
/** 用户删除前置校验（admin 自删 / OAuth-only fail-closed）。 */
async function assertUserDeletable(
  user: { id: string; role?: string | null | undefined },
  emailConfirmationEnabled: boolean | undefined,
): Promise<void> {
  if (user.role === "admin") {
    throw new APIError("FORBIDDEN", {
      code: "ADMIN_SELF_DELETE_FORBIDDEN",
      message: "管理员账号不可自删",
    });
  }
  // 邮件确认通道本身就是二次确认：OAuth-only 用户也可通过邮件链接删除。
  if (emailConfirmationEnabled) return;
  const { hasCredentialAccount } = await import("@/data/users");
  if (!(await hasCredentialAccount(user.id))) {
    throw new APIError("FORBIDDEN", {
      code: "DELETION_NOT_AVAILABLE",
      message: "请联系管理员删除账号",
    });
  }
}

export function buildDeleteUserGuard(options: { emailConfirmationEnabled?: boolean } = {}) {
  return async (user: { id: string; role?: string | null }) => {
    await assertUserDeletable(user, options.emailConfirmationEnabled);
  };
}

/** /sign-up/* 分支：注册开关拦截 + 注册方式校验（v2.2.5 C18/C19，服务端强制） */
async function handleSignUpGuard(ctx: { body?: unknown }): Promise<void> {
  await assertSignUpAllowed("email");
  const { getSetting } = await import("@/data/system-settings");
  // registration_identifier=username：唯一登录标识是 username（不是可重复的 name）
  const identifier = await getSetting("registration_identifier");
  if (identifier === "username") {
    const body = jsonObject(ctx.body);
    const username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : null;
    if (!username) {
      throw new APIError("BAD_REQUEST", {
        code: "USERNAME_REQUIRED",
        message: "用户名不能为空",
      });
    }
    {
      const { getUserByUsername } = await import("@/data/user-lookup");
      if (await getUserByUsername(username)) {
        throw new APIError("CONFLICT", {
          code: "USERNAME_TAKEN",
          message: "用户名已被占用",
        });
      }
    }
  }
}

/**
 * 注册熔断统一断言（A-03/P0，05-security §4.1 修复建议）。
 *
 * `allow_registration=false` 时拒绝**一切自助建号通道**；三通道共用：
 * - `/sign-up*` 端点（email 注册）
 * - `/sign-in/magic-link` 发放（未知邮箱不发信，handleMagicLinkSendGuard）
 * - `user.create.before` 汇合点（magic-link/OAuth 建号兜底，
 *   signUpGuardUserCreateBefore——覆盖「先开后关」翻转窗口与端点旁路）
 *
 * @param kind - 建号通道（仅审计归因用，拒绝语义一致）
 */
export async function assertSignUpAllowed(kind: "email" | "magic-link" | "oauth"): Promise<void> {
  const { getSetting } = await import("@/data/system-settings");
  if ((await getSetting("allow_registration")) === "false") {
    throw new APIError("FORBIDDEN", {
      code: "REGISTRATION_DISABLED",
      message: kind === "oauth" ? "登录失败，请稍后重试" : "注册已关闭",
    });
  }
}

/** /sign-in/magic-link 发放分支：关闭注册时未知邮箱直接拒绝（不发信） */
async function handleMagicLinkSendGuard(ctx: {
  body?: unknown;
  request?: Request | undefined;
}): Promise<void> {
  const { getSetting } = await import("@/data/system-settings");
  if ((await getSetting("allow_registration")) !== "false") return;
  const body = asRecord<{ email?: unknown }>(ctx.body);
  const email = typeof body.email === "string" ? body.email.toLowerCase() : null;
  if (!email) return; // 缺 email：交由端点自身校验
  const { getUserEmailRoleStatus } = await import("@/data/users");
  if (await getUserEmailRoleStatus(email)) return; // 存量用户：magic-link 登录不受注册开关影响
  // 动态 import：与文件既有 DAL 装配同模式（audit 拒绝路径统一落库 + 失败计数）
  const { insertLoginLog, observeAuditWriteFailure } = await import("@/data/audit-logs");
  try {
    await insertLoginLog({
      email,
      ip: resolveRequestIp(ctx.request),
      userAgent: ctx.request?.headers.get("user-agent") ?? undefined,
      result: "error",
      failReason: "MAGIC_LINK_REGISTRATION_DISABLED",
    });
  } catch (error) {
    observeAuditWriteFailure("login-log:magic-link-send-denied", error);
  }
  throw new APIError("FORBIDDEN", {
    code: "REGISTRATION_DISABLED",
    message: "注册已关闭",
  });
}

/** 通道判定：建号/会话创建源自哪条登录通道 */
function channelKindOfPath(path: string | null): "email" | "magic-link" | "oauth" | null {
  if (!path) return null;
  if (path === "/magic-link/verify" || path.endsWith("/magic-link/verify")) return "magic-link";
  if (path.startsWith("/sign-up")) return "email";
  if (path === "/sign-in/social" || path.startsWith("/callback/")) return "oauth";
  return null;
}

/** 建号拒绝审计（真实原因入 login_logs；装载/写入失败静默降级，不改拒绝语义） */
async function recordCreateDenial(
  kind: "email" | "magic-link" | "oauth",
  data: Record<string, unknown>,
  context: unknown,
): Promise<void> {
  const log = await import("@/data/audit-logs").catch(() => null);
  if (!log) return;
  const request = readHookRequest(context);
  const email = typeof data.email === "string" ? data.email : undefined;
  try {
    await log.insertLoginLog({
      email,
      ip: resolveRequestIp(request),
      userAgent: request?.headers.get("user-agent") ?? undefined,
      result: "error",
      failReason: `${kind.toUpperCase().replace(/-/g, "_")}_REGISTRATION_DISABLED`,
    });
  } catch (auditError) {
    log.observeAuditWriteFailure(`login-log:${kind}-registration-disabled`, auditError);
  }
}

/**
 * `user.create.before` 注册兜底守卫（A-03/P0，与 oauthUserCreateBefore 链式装配）。
 *
 * 建号通道 = magic-link 验证 / 社交登录 / sign-up：`allow_registration=false`
 * 一律拒绝（拒绝呈现：magic-link redirectWithError / OAuth 302 / 注册端点 403）。
 * 无 HTTP 端点上下文（system action / 内部脚本）不属自助注册通道 → 放行。
 */
export async function signUpGuardUserCreateBefore<T extends Record<string, unknown>>(
  data: T,
  context: unknown,
): Promise<T> {
  const kind = channelKindOfPath(readHookPath(context));
  if (!kind) return data;
  try {
    await assertSignUpAllowed(kind);
  } catch (error) {
    await recordCreateDenial(kind, data, context);
    throw error;
  }
  return data;
}

/** /admin/* 白名单档①：只读端点 + 自研后台依赖的受控写端点（adminMiddleware 已保护） */
const ADMIN_READ_ONLY_PATHS = new Set<string>([
  "/admin/get-user",
  "/admin/list-users",
  "/admin/list-user-sessions",
  "/admin/has-permission",
  // 自研用户详情「撤销会话」依赖官方内建管理 API；端点自身校验 admin 会话。
  "/admin/revoke-user-session",
  // P2 代登录：官方端点校验 admin 权限；UI 代登录入口使用同一 Cookie 通道。
  "/admin/impersonate-user",
  // 结束代登录（Phase 3）：该端点自身即校验 `session.impersonatedBy` +
  // `admin_session` 签名 cookie（routes.mjs:630-651），无代登录上下文一律
  // BAD_REQUEST/INTERNAL_SERVER_ERROR，管理员身份来自签名 cookie 而非请求体，
  // 因此可从浏览器通道直调（官方 UI 的 StopImpersonating 依赖此路径）。
  "/admin/stop-impersonating",
]);

/** /admin/* 白名单判定（A-17）：非白名单一律 403 ENDPOINT_DISABLED */
function assertAdminPathAllowed(path: string): void {
  if (ADMIN_READ_ONLY_PATHS.has(path)) return;
  throw new APIError("FORBIDDEN", {
    code: "ENDPOINT_DISABLED",
    message: "该通道已停用，请使用管理后台对应功能",
  });
}

// A-05 2FA 通道阻断守卫实现见 ./two-factor-channel-guard.ts（≤500 行门）；
// re-export 保持 config.ts 装配路径不变
export { buildTwoFactorChannelGuardBefore } from "@/lib/auth/two-factor-channel-guard";

/**
 * 路径分派（buildSignInRoleGuard 内部；全端点执行，按 ctx.path 自过滤）。
 *
 * A-17 白名单三档（详注见 assertAdminPathAllowed）：/admin/* 默认拒绝；
 * A-03：/sign-in/magic-link 在注册熔断下拦未知邮箱；v2.2.5：/sign-in/email
 * 角色禁用、/sign-up* 注册开关+标识。
 */
/** /delete-user 请求前置守卫：admin / 无邮件且无密码账号在发信前拒绝。 */
async function handleDeleteUserPreGuard(options: {
  emailConfirmationEnabled?: boolean;
}): Promise<void> {
  const { getCachedSession } = await import("@/lib/auth/cached-session");
  const session = await getCachedSession();
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id) return;
  await assertUserDeletable({ id: user.id, role: user.role }, options.emailConfirmationEnabled);
}

/** /sign-in/username：角色禁用与邮箱通道同口径（模糊错误 + 审计）。 */
async function handleSignInUsernameGuard(ctx: {
  body?: unknown;
  request?: Request | undefined;
}): Promise<void> {
  const body = asRecord<{ username?: unknown }>(ctx.body);
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  if (!username) return;
  const { getUserByUsernameRoleStatus } = await import("@/data/user-lookup");
  const status = await getUserByUsernameRoleStatus(username);
  if (status && !status.roleEnabled) {
    await rejectDisabledRole(status.email ?? undefined, ctx.request);
  }
}

/** 路径守卫签名（applyPathGuards 分派用） */
type PathGuard = (ctx: {
  path?: string;
  body?: unknown;
  request?: Request | undefined;
}) => Promise<void> | void;

/**
 * 端点 → 守卫映射（登录方式守卫已在分派前统一执行）。
 *
 * @param options - emailConfirmationEnabled 等装配期开关
 * @returns 精确路径守卫表
 */
function buildExactGuards(options: {
  emailConfirmationEnabled?: boolean;
}): Record<string, PathGuard> {
  return {
    "/delete-user": () => handleDeleteUserPreGuard(options),
    "/sign-in/username": (ctx) => handleSignInUsernameGuard(ctx),
    "/sign-in/email": (ctx) => handleSignInEmailGuard(ctx),
    "/sso/register": (ctx) => assertSsoRegisterAllowed(ctx.body),
    "/sign-in/magic-link": (ctx) => handleMagicLinkSendGuard(ctx),
  };
}

// oxlint-disable-next-line complexity -- 端点白名单/守卫分派为线性分支
async function applyPathGuards(
  ctx: {
    path?: string;
    body?: unknown;
    request?: Request | undefined;
  },
  options: { emailConfirmationEnabled?: boolean } = {},
): Promise<void> {
  await assertLoginMethodAllowed(ctx);
  const path = ctx.path;
  if (!path) return;

  const exact = buildExactGuards(options)[path];
  if (exact) return exact(ctx);

  // v2.2.5 C18/C19：注册开关 + 注册方式（allow_registration=false 拒绝全部注册端点）
  if (path.startsWith("/sign-up")) return handleSignUpGuard(ctx);
  // A-17（P1）：/admin/* 白名单（黑名单会漏上游新增写端点，ARCH-P1-1；
  // 官方 admin 插件 1.7.14 无端点禁用配置面，AdminOptions 全集已核，白名单只能落 hooks.before）
  if (path.startsWith("/admin/")) assertAdminPathAllowed(path);
}

/**
 * 构建登录角色守卫 hooks.before（装配进 config hooks.before）。
 *
 * @returns AuthMiddleware（全部端点执行，内部按路径过滤）
 */
export function buildSignInRoleGuard(options: { emailConfirmationEnabled?: boolean } = {}) {
  return async (ctx: {
    path?: string;
    body?: unknown;
    request?: Request | undefined;
  }): Promise<Record<string, never>> => {
    await applyPathGuards(ctx, options);
    return {};
  };
}
