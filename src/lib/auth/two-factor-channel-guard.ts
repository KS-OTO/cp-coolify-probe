/**
 * A-05（P0）2FA 通道阻断守卫（裁决 §9.1-1 方案 A：阻断止血）。
 *
 * 从 role-login-guard.ts 拆出（≤500 行门），经其 re-export 保持装配路径。
 *
 * 官方 two-factor 强制点 matcher 仅 `/sign-in/{email,username,phone-number}`
 * （two-factor/index.mjs:247-250 FACTS），magic-link 验证与 OAuth 回调直接建
 * 会话不触发第二因子——已开 TOTP 的账号可被单因子登入（05-security §8.1 P0-2）。
 *
 * 语义：目标用户 `twoFactorEnabled=true` 时，来自 passwordless 通道的会话创建
 * **一律拒绝**（错误码 `TWO_FACTOR_REQUIRED` 可识别）：magic-link、OAuth/SSO 回调、
 * email-OTP、phone-number OTP、passkey、anonymous（防御性）. 可恢复通道文案引导
 * 走密码 + 验证码；OAuth 通道模糊呈现防信息泄露。并写登录审计（真实通道归因
 * failReason）。
 * 密码 + 2FA 正常通道与管理员 impersonation（服务端通道）不受影响。
 */
import { APIError } from "better-auth";

import { readHookPath, readHookRequest } from "@/lib/auth/hook-path";
import { resolveClientIp } from "@/lib/net/client-ip";

/** 从请求头解析客户端 IP（契约 1；与 guard 主文件口径一致） */
function resolveRequestIp(request: Request | null | undefined): string | undefined {
  return resolveClientIp(request?.headers ?? null) ?? undefined;
}

/** 官方 2FA 未覆盖的 passwordless 会话创建通道 */
type BlockedChannel =
  | "magic-link"
  | "oauth"
  | "email-otp"
  | "email-verification"
  | "phone-otp"
  | "passkey"
  | "anonymous";

/** 去掉 /api/auth basePath（hook 的 request.url 回退包含 basePath）。 */
function normalizeAuthPath(path: string): string {
  const marker = "/api/auth";
  const index = path.indexOf(marker);
  return index >= 0 ? path.slice(index + marker.length) || "/" : path;
}

/** 精确匹配的 passwordless 会话创建端点。 */
const BLOCKED_ENDPOINTS: Readonly<Record<string, BlockedChannel>> = {
  "/sign-in/social": "oauth",
  "/sign-in/email-otp": "email-otp",
  "/verify-email": "email-verification",
  "/email-otp/verify-email": "email-verification",
  "/phone-number/verify": "phone-otp",
  "/passkey/verify-authentication": "passkey",
  "/sign-in/anonymous": "anonymous",
};

/** A-05 阻断通道判定：所有可绕过官方 2FA matcher 的 passwordless 会话创建面 */
function blockedChannelOfPath(path: string | null): BlockedChannel | null {
  if (!path) return null;
  const normalized = normalizeAuthPath(path);
  if (normalized === "/magic-link/verify" || normalized.endsWith("/magic-link/verify")) {
    return "magic-link";
  }
  if (normalized.includes("/callback/")) return "oauth";
  return BLOCKED_ENDPOINTS[normalized] ?? null;
}

/** 通道 → 审计归因 failReason（仅服务端可见） */
const CHANNEL_FAIL_REASON: Record<BlockedChannel, string> = {
  "magic-link": "MAGIC_LINK_2FA_BLOCKED",
  oauth: "OAUTH_2FA_BLOCKED",
  "email-otp": "EMAIL_OTP_2FA_BLOCKED",
  "email-verification": "EMAIL_VERIFICATION_2FA_BLOCKED",
  "phone-otp": "PHONE_OTP_2FA_BLOCKED",
  passkey: "PASSKEY_2FA_BLOCKED",
  anonymous: "ANONYMOUS_2FA_BLOCKED",
};

/**
 * 构建 session.create.before 守卫。
 *
 * @returns databaseHooks.session.create.before 处理器（放行时返回 void）
 */
export function buildTwoFactorChannelGuardBefore() {
  return async (session: { userId: string }, context: unknown): Promise<void> => {
    const blockedChannel = blockedChannelOfPath(readHookPath(context));
    if (!blockedChannel) return; // email 登录 / 2FA 完成 / 内部通道——非阻断面

    const { twoFactorEnabled, email } = await loadLoginGuardFlags(session.userId);
    if (!twoFactorEnabled) return; // 未开 2FA：现状放行（A-05 承诺只约束已启用者）

    const request = readHookRequest(context);
    await recordBlocked(session.userId, email, blockedChannel, request);
    throw new APIError("FORBIDDEN", {
      code: "TWO_FACTOR_REQUIRED",
      message:
        blockedChannel === "magic-link" ||
        blockedChannel === "email-otp" ||
        blockedChannel === "email-verification" ||
        blockedChannel === "phone-otp" ||
        blockedChannel === "passkey"
          ? "该账号已启用两步验证，请使用密码 + 验证码登录"
          : "登录失败，请稍后重试", // OAuth/anonymous：模糊呈现（红线 3/5），真实原因仅审计可见
    });
  };
}

/** 查询用户 2FA 标记与邮箱（动态 import：DB 链解耦，与 app-auth.ts 同模式） */
async function loadLoginGuardFlags(
  userId: string,
): Promise<{ twoFactorEnabled: boolean; email: string | null }> {
  const [{ db }, { users }, { eq }] = await Promise.all([
    import("@/db"),
    import("@/db/schema"),
    import("drizzle-orm"),
  ]);
  const [row] = await db
    .select({ twoFactorEnabled: users.twoFactorEnabled, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return { twoFactorEnabled: Boolean(row?.twoFactorEnabled), email: row?.email ?? null };
}

/** 拒绝审计（写失败 observe 计数后静默——fail-closed 拒绝语义优先） */
async function recordBlocked(
  userId: string,
  email: string | null,
  blockedChannel: BlockedChannel,
  request: Request | null | undefined,
): Promise<void> {
  try {
    const { insertLoginLog, observeAuditWriteFailure } = await import("@/data/audit-logs");
    try {
      await insertLoginLog({
        userId,
        email: email ?? undefined,
        ip: resolveRequestIp(request),
        userAgent: request?.headers.get("user-agent") ?? undefined,
        result: "error",
        failReason: CHANNEL_FAIL_REASON[blockedChannel],
      });
    } catch (error) {
      observeAuditWriteFailure(`login-log:${blockedChannel}-2fa-blocked`, error);
    }
  } catch {
    // 审计装载失败不阻断拒绝
  }
}
