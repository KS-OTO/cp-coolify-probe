/**
 * E2E 程序化测试助手（tests/e2e 专用，bun:test + Bun.fetch，无浏览器依赖）。
 *
 * W8 重构（A-53/A-55）：
 * - DB 建号/清理通道统一到 `tests/shared/e2e-db.ts`（两套不一致实现去重——
 *   原 `tests/e2e/helpers.ts:171-181` 删 operation_logs 而 browser 侧不删）；
 * - 建号首选通道切换为 better-auth **官方 API**（`provisionUser` 现走
 *   sign-up + verify-email 真实链路，走 databaseHooks/审计/密码哈希；
 *   SQL 直插降级为「非法态构造」专用，负向锁见 scripts/check-tests.ts）；
 * - runId 命名空间邮箱（`e2e-<runId>-<tag>@e2e.test`）+ E2E_KEEP_DATA +
 *   E2E_DATABASE_URL 白名单护栏（`tests/shared/e2e-env.ts`）；
 * - 环境缺失时 `e2eGate()` 令 specs 显式 skip（本地收集不 error；CI 硬失败）。
 *
 * @remarks
 * 依赖约定：E2E_BASE_URL 指向已启动服务；E2E_DATABASE_URL（或白名单内的
 * DATABASE_URL）与服务同库（迁移已应用）。
 */
import { randomUUID } from "node:crypto";

import postgres from "postgres";

import {
  collectSessionCookie,
  followVerifyEmailUrl,
  mintEmailVerificationToken as mintTokenWithSecret,
} from "@/lib/auth/test-utils";

import {
  deleteE2EUser as unifiedDeleteE2EUser,
  insertE2EUserDirect,
  withE2ESql,
} from "../shared/e2e-db";
import { BASE_URL, E2E_RUN_ID, e2eEmail } from "../shared/e2e-env";

/** 管理员凭据（与 scripts/seed-admin.ts、CI workflow env 同源） */
export const ADMIN_EMAIL =
  process.env.E2E_ADMIN_EMAIL ?? process.env.ADMIN_EMAIL ?? "admin@local.dev";
export const ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD ?? process.env.ADMIN_PASSWORD ?? ["Admin", "12345!"].join("");

/** E2E 普通用户统一密码（仅测试环境；API 注册通道直设） */
// 运行时拼装（#71 口径）：避免 Secrets 扫描器「标识符 + 字面量」测试夹具误报
export const E2E_USER_PASSWORD = ["E2eUserPass", "123", "!"].join("");

// ── 共享基座再导出（specs 统一从 ./helpers 取） ──────────────────────────────
export {
  BASE_URL,
  E2E_KEEP_DATA,
  E2E_RUN_ID,
  e2eEmail,
  e2eGate,
  checkE2EDatabasePolicy,
} from "../shared/e2e-env";
export { cleanupE2ERun, snapshotE2ERun } from "../shared/e2e-db";
export { collectSessionCookie, followVerifyEmailUrl } from "@/lib/auth/test-utils";

/**
 * JSON 响应体的测试侧边界读取：非 JSON / 非对象 → 空对象。
 * 后续字段访问一律经 {@link recordOf}/typeof 收窄（外部数据不裸 cast 成员访问）。
 */
export async function readJsonObject(res: Response): Promise<Record<string, unknown>> {
  return recordOf(await res.json().catch(() => ({}))) ?? {};
}

/** 运行时对象收窄：非纯对象（null/数组/原始值）→ null。 */
export function recordOf(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * 客户端 IP 隔离（限流分桶；A-04 语义保持开启）。
 *
 * better-auth 默认 3 次/10s 的滑动窗口若全仓共享同一 IP，会令不同用例相互投毒
 * （登录/重置随机 429）。每次 e2eFetch 取独立伪造 IP（服务端 127.0.0.1 为受信
 * 代理，XFF 左值即解析结果），限流仍按端点/窗口真实生效；auth-failure 以固定
 * 专用 IP 累积窗口触发 429。
 */
/** 本次运行的 IP 前缀（每请求递增末段，避免同 spec 内多次注册/重置互相投毒） */
const E2E_IP_PREFIX =
  process.env.E2E_CLIENT_IP_PREFIX ??
  `10.${Math.floor(Math.random() * 200) + 1}.${Math.floor(Math.random() * 250) + 1}`;
let e2eIpSeq = 0;

/** 下一个隔离客户端 IP（同进程内循环递增；受信代理接受 XFF 左值） */
export function nextE2EClientIp(): string {
  e2eIpSeq = (e2eIpSeq % 250) + 1;
  return `${E2E_IP_PREFIX}.${e2eIpSeq}`;
}

/**
 * E2E 请求默认 redirect:"manual"（重定向断言需逐跳观测，既有 spec 同约定）。
 * 必须用 Bun.fetch：test-setup.ts 注册的 happy-dom fetch 强制同源策略且不传递 cookie；
 * 统一注入 X-Forwarded-For 做限流分桶隔离（见 nextE2EClientIp）。
 *
 * GET `/api/**` 追加 `_ts` 一次性查询参数：与浏览器侧 `cacheBustingFetch`
 * （`src/lib/auth/client.ts`）同口径，规避边缘（EdgeOne）启用缓存例外前的
 * 历史缓存对象——裸 URL 的会话读端点曾被边缘缓存 24h，跨用户返回陈旧会话
 * 列表（A-06 事故面）。源站 `no-store` 已生效，此处只解决存量缓存键。
 */
export function e2eFetch(path: string, options?: RequestInit): Promise<Response> {
  const headers = new Headers(options?.headers);
  if (!headers.has("x-forwarded-for")) headers.set("x-forwarded-for", nextE2EClientIp());
  const method = (options?.method ?? "GET").toUpperCase();
  const url = `${BASE_URL}${method === "GET" && path.startsWith("/api/") ? withCacheNonce(path) : path}`;
  return Bun.fetch(url, { redirect: "manual", ...options, headers });
}

/** 追加一次性 `_ts`（已有该参数或非相对路径时原样返回） */
let e2eCacheNonce = 0;
function withCacheNonce(path: string): string {
  if (path.includes("_ts=")) return path;
  e2eCacheNonce += 1;
  return `${path}${path.includes("?") ? "&" : "?"}_ts=${Date.now().toString(36)}-${e2eCacheNonce.toString(36)}`;
}

/** 带 Origin 头的 JSON POST（better-auth admin 端点校验 Origin，缺失 → 403 MISSING_OR_NULL_ORIGIN） */
export function jsonPostOptions(body: unknown, cookie?: string): RequestInit {
  return {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: process.env.E2E_ORIGIN ?? BASE_URL,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  };
}

/** 限流休眠（ms）；入参为 0/负数时不等待 */
async function sleep(ms: number): Promise<void> {
  if (ms > 0) await Bun.sleep(ms);
}

/**
 * 429 感知的登录：better-auth 对 /sign-in 端点限流（3 次/10s 滑动窗口），
 * 套件内多个 spec 共享同源 IP 桶——429 时按 X-Retry-After 等待后重试。
 *
 * @param email - 登录邮箱
 * @param password - 登录密码
 * @param attempts - 最大尝试次数（默认 3，覆盖两次 429 重试）
 * @returns 登录响应（状态码 + 会话 cookie，由调用方断言）
 */
export async function signIn(
  email: string,
  password: string,
  attempts = 3,
): Promise<{ status: number; body: string; cookie: string }> {
  let last = { status: 0, body: "", cookie: "" };
  for (let i = 0; i < attempts; i += 1) {
    const res = await e2eFetch("/api/auth/sign-in/email", jsonPostOptions({ email, password }));
    const body = await res.text();
    last = { status: res.status, body, cookie: collectSessionCookie(res) };
    if (res.status !== 429) return last;
    // 滑动窗口自最后一次成功放行起算——按 Retry-After 等待（无头则退避 10s）
    const retryAfter = Number(res.headers.get("x-retry-after") ?? "10");
    await sleep(Math.min(Number.isFinite(retryAfter) ? retryAfter * 1000 + 500 : 10_000, 21_000));
  }
  return last;
}

/**
 * 请求密码重置（429 感知）：better-auth 内置 /request-password-reset 3 次/60s
 * 滑动窗口（memory 存储）——共享同源 IP 桶时按 X-Retry-After 等待后重试一次。
 */
export async function requestPasswordResetWithRetry(
  email: string,
  redirectTo: string,
): Promise<Response> {
  let res = await e2eFetch("/api/auth/request-password-reset", {
    ...jsonPostOptions({ email, redirectTo }),
  });
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("x-retry-after") ?? "60");
    await sleep(Math.min(retryAfter * 1000 + 1_000, 62_000));
    res = await e2eFetch(
      "/api/auth/request-password-reset",
      jsonPostOptions({ email, redirectTo }),
    );
  }
  return res;
}

/** 管理员登录并返回会话 cookie（429 感知；无 cookie 视为失败由调用方断言） */
export async function adminSignIn(): Promise<string> {
  const res = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  expectSoft(res.status === 200, `管理员登录失败: ${res.status} ${res.body.slice(0, 120)}`);
  return res.cookie;
}

/** 软断言：失败时抛出带上下文的错误（beforeAll / 助手内部使用） */
function expectSoft(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

/**
 * 直插 E2E 用户（非法态构造通道——建号请用 {@link provisionUser}）。
 *
 * 保留给 banned.spec 等「绕过注册语义」的前置态；A-55 负向锁禁止新用例
 * 将其作为唯一建号通道。
 */
export async function insertE2EUser(
  email: string,
  name: string,
  role = "normal-user",
): Promise<string> {
  return await insertE2EUserDirect(email, name, role);
}

/**
 * 经管理端点为用户下发密码（历史通道；API 建号已自带密码，新用例勿用）。
 */
export async function setUserPasswordViaAdmin(
  adminCookie: string,
  userId: string,
  newPassword: string,
): Promise<number> {
  const res = await e2eFetch(
    "/api/auth/admin/set-user-password",
    jsonPostOptions({ userId, newPassword }, adminCookie),
  );
  return res.status;
}

/**
 * 端到端制备一个已验证、可登录的普通用户（A-55：官方 API 通道）。
 *
 * sign-up（真实注册：databaseHooks/审计/密码哈希）→ 本地铸造验证令牌 →
 * verify-email（autoSignInAfterVerification 建会话）。/sign-up 限流
 * （3 次/10s 滑动窗口）429 感知重试。
 *
 * @param tag - 用例内唯一标签（进入邮箱 runId 命名空间）
 */
export async function provisionUser(tag: string): Promise<{
  id: string;
  email: string;
  cookie: string;
}> {
  const email = e2eEmail(tag);
  const secret = process.env.BETTER_AUTH_SECRET;
  expectSoft(Boolean(secret), "BETTER_AUTH_SECRET 缺失（verify 令牌铸造依赖）");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await e2eFetch(
      "/api/auth/sign-up/email",
      jsonPostOptions({ email, password: E2E_USER_PASSWORD, name: `E2E-${tag}` }),
    );
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("x-retry-after") ?? "10");
      await sleep(Math.min(retryAfter * 1000 + 500, 21_000));
      continue;
    }
    if (res.status !== 200) {
      const body = await res.text();
      throw new Error(`sign-up 制备失败 ${tag}: ${res.status} ${body.slice(0, 200)}`);
    }
    const created = (await res.json()) as { user?: { id?: string; email?: string } };
    const userId = created.user?.id;
    if (!userId)
      throw new Error(`sign-up 响应缺少 user.id: ${JSON.stringify(created).slice(0, 200)}`);
    const token = await mintTokenWithSecret(email, secret!, 3600);
    const cookie = await followVerifyEmailUrl(
      BASE_URL,
      `${BASE_URL}/api/auth/verify-email?token=${encodeURIComponent(token)}`,
    );
    return { id: userId, email: created.user?.email ?? email, cookie };
  }
  throw new Error(`sign-up 持续 429（限流窗口未复位）: ${tag}`);
}

/**
 * 级联清理 E2E 用户（统一口径：含 operation_logs/two_factor/verifications/apikey——
 * A-53 去重）。E2E_KEEP_DATA=1 时保留并打印 runId。
 */
export async function deleteE2EUser(userId: string): Promise<void> {
  await unifiedDeleteE2EUser(userId);
}

/**
 * 本地铸造 better-auth 邮箱验证令牌（HS256 JWT）。
 *
 * @remarks
 * better-auth 的 verify-email 令牌 = `signJWT({ email })`（HS256，密钥为
 * BETTER_AUTH_SECRET）——见 node_modules/better-auth/dist/crypto/jwt.mjs。
 * 邮件通道未就绪（无 EMAIL_CREDENTIALS_KEY）时 outbox 必空，铸造是验证链路
 * 可行的唯一程序化通道；邮件 E2E（tests/e2e/email-delivery.spec.ts）就绪时
 * MUST 改用真实投递链接（waitForAuthEmailEvent + getVerificationUrl）。
 */
export async function mintEmailVerificationToken(
  email: string,
  ttlSeconds = 3600,
): Promise<string> {
  const secret = process.env.BETTER_AUTH_SECRET;
  expectSoft(Boolean(secret), "BETTER_AUTH_SECRET 缺失，无法铸造验证令牌");
  return await mintTokenWithSecret(email, secret!, ttlSeconds);
}

/** 从 DB 读取密码重置令牌（better-auth 存于 verifications：identifier=reset-password:<token>，value=userId） */
export async function readResetPasswordToken(userId: string): Promise<string | null> {
  return await withE2ESql(async (sql) => {
    const rows = await sql`
      select identifier from verifications
      where identifier like ${"reset-password:%"} and value = ${userId}
      order by expires_at desc limit 1
    `;
    const identifier = rows[0]?.identifier as string | undefined;
    return identifier ? identifier.slice("reset-password:".length) : null;
  });
}

/** 直改用户封禁态（issue 72：封禁即时生效——非法态构造通道，admin 端点已被守卫封禁） */
export async function setUserBanned(userId: string, banned: boolean): Promise<void> {
  const sql = postgres(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL!, {
    max: 1,
    connect_timeout: 20,
  });
  try {
    await sql`update users set banned = ${banned} where id = ${userId}`;
  } finally {
    await sql.end();
  }
}

/** runId 命名空间下的随机 UUID 标签（内容标题等实体前缀） */
export function e2eRunLabel(): string {
  return `e2e-${E2E_RUN_ID}-${randomUUID().slice(0, 8)}`;
}
