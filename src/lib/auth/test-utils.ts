/**
 * E2E 测试用户/组织制备 helper（W8 · A-55 负向锁配套）。
 *
 * 唯一合法建号通道：better-auth **官方 API**（HTTP `sign-up` / system action
 * `createOrganization`），走 databaseHooks、审计、密码哈希、限流与邮箱验证语义。
 * SQL 直插仅保留为「非法态构造」与清理通道（tests/shared/e2e-db.ts），
 * 负向锁规则见 scripts/check-tests.ts。
 *
 * 设计约束：
 * - 本模块不得被应用代码 import（同 src/lib/auth/cli.ts 口径）；只被 tests/** 使用。
 * - fetch 通道：`bun test` 下 happy-dom 会劫持 global fetch（强制同源、不透传
 *   cookie）——显式走 Bun.fetch；Playwright/Node 下走原生 fetch。
 * - 组织创建走官方 system action（无 session + body.userId，绕开
 *   allowUserToCreateOrganization:false——00-summary A-02 同语义），
 *   创建后 owner 成员行由 better-auth 原生写入并在此断言。
 */
import { SignJWT } from "jose";

// default export 即 betterAuth(cliAuthOptions) 实例（schema 同源、空 OAuth/邮件配置不影响
// 组织写路径）；仅测试通道使用，应用代码不得 import 本模块
import { cookieHeaderHasSession } from "./session-cookie";

/** better-auth 会话 cookie 名见 ./session-cookie.ts（https 部署带 __Secure- 前缀） */

/** 原生/ Bun fetch 二选一（happy-dom 劫持规避，理由见模块头注释） */
const fetchImpl: typeof fetch = typeof Bun !== "undefined" ? Bun.fetch : fetch;

/** 收集 set-cookie 中的会话 cookie 串（多 cookie 拼接，better-auth 口径）。 */
export function collectSessionCookie(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

/**
 * 本地铸造 better-auth 邮箱验证令牌（HS256 JWT，与 better-auth signJWT 同格式）。
 *
 * 邮件通道不可用（无 EMAIL_CREDENTIALS_KEY / Mailpit）时的验证链接等价输入——
 * 服务端仍完整执行验签 + 邮箱归属校验 + autoSignInAfterVerification 建会话。
 */
export async function mintEmailVerificationToken(
  email: string,
  secret: string,
  ttlSeconds = 3600,
): Promise<string> {
  return await new SignJWT({ email: email.toLowerCase() })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .sign(new TextEncoder().encode(secret));
}

/**
 * 验证邮箱（GET /api/auth/verify-email?token=…）并返回会话 cookie。
 *
 * @param baseUrl - 服务基址
 * @param verifyUrl - 完整验证链接（邮件链路 getVerificationUrl 或 mint 组装）
 */
export async function followVerifyEmailUrl(baseUrl: string, verifyUrl: string): Promise<string> {
  const res = await fetchImpl(verifyUrl.startsWith("http") ? verifyUrl : `${baseUrl}${verifyUrl}`, {
    redirect: "manual",
  });
  // better-auth 1.7.14：GET verify-email 无 callbackURL → 200(JSON)；带 callbackURL → 302。
  // 两种形态都通过 Set-Cookie 建会话（autoSignInAfterVerification），断言看状态集合与 cookie。
  if (res.status !== 200 && res.status !== 302) {
    throw new Error(`verify-email 预期 200/302（autoSignInAfterVerification），实际 ${res.status}`);
  }
  const cookie = collectSessionCookie(res);
  if (!cookieHeaderHasSession(cookie)) {
    throw new Error(
      `verify-email ${res.status} 未携带会话 cookie：${JSON.stringify(res.headers.getSetCookie())}`,
    );
  }
  return cookie;
}
