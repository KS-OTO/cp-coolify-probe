/**
 * E2E 环境基座（W8 · A-53 / A-55）。
 *
 * 职责（tests/e2e 与 tests/browser-e2e 共享，单一事实源）：
 * 1. runId 命名空间：所有测试实体（邮箱 / 组织 slug / Key 名 / 内容标题）统一
 *    `e2e-<runId>-<tag>` 前缀，邮箱域固定 `@e2e.test`——清理按前缀精确匹配，
 *    禁止 `like 'E2E-Key-%'` 全局模糊删除（04-qa §6.2/§6.6）。
 * 2. 本地数据库护栏（A-55）：E2E 只允许连接 localhost / 127.0.0.1 / ::1 /
 *    主机名含 e2e 的库；`NODE_ENV=production` 一律拒绝。CI 环境不满足 →
 *    启动即抛（拒绝启动）；本地不满足 → 响亮 console.error 并令 e2eGate
 *    不可用（用例显式 skip，绝不连库）。
 * 3. `.env.local` 补充提取：test-setup.ts 只兜底 DATABASE_URL/BETTER_AUTH_SECRET，
 *    本文件补充 E2E_DATABASE_URL / EMAIL_CREDENTIALS_KEY（识别 test-setup 的
 *    32×0x07 占位值并替换为本地真实 key）/ E2E_SMTP_* / E2E_MAILPIT_API——
 *    否则本地 outbox 解密永远对不上服务端加密所用密钥（A-09 假就绪的根因）。
 * 4. 数据留存（A-53 修订）：**默认保留**并按 run 导出快照（含审计表），
 *    仅 `E2E_CLEANUP=1` 时清理；快照落在 `test-results/e2e-data/`（gitignore）。
 *
 * @remarks 本模块零第三方依赖（不 import postgres / playwright / @/），
 * 可被 playwright.config.ts 与 Node（Playwright worker）安全加载。
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** 从 cwd 向上定位仓库根的 `.env.local`（Playwright config 以 CJS 加载，禁用 import.meta）。 */
function findLocalEnvPath(): string {
  let current = process.cwd();
  for (;;) {
    const candidate = resolve(current, ".env.local");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) return resolve(process.cwd(), ".env.local");
    current = parent;
  }
}

/** 仓库根目录下的 `.env.local`（bun test / Playwright 的 cwd 可能不同） */
const LOCAL_ENV_PATH = findLocalEnvPath();

// 先加载基址/管理员凭据，避免下面的 BASE_URL 常量在 loadLocalEnvKeys 之前求值。
loadLocalEnvKeys(["E2E_BASE_URL", "E2E_ORIGIN", "E2E_ADMIN_EMAIL", "E2E_ADMIN_PASSWORD"]);

/** 被测服务基址（bun 侧默认 3000，Playwright 默认 3100，经 E2E_BASE_URL 注入） */
export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

/** 本次运行的命名空间（CI 经 E2E_RUN_ID 注入；未注入则本地生成） */
export const E2E_RUN_ID: string =
  process.env.E2E_RUN_ID ?? `run-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;

/**
 * 数据留存策略（2026-10-31 修订）：**默认保留**，供人工按 E2E 数据回溯需求实现。
 *
 * - 保留（默认）：cleanup 不删库，run 结束导出 `test-results/e2e-data/<runId>.json`
 *   （含用户/组织/会话/操作日志/登录日志），管理后台即可对照审查；
 * - 清理：仅显式 `E2E_CLEANUP=1`（或旧版兼容值 `E2E_KEEP_DATA=0/false`）。
 *
 * 历史行为（默认删除、仅失败保留）导致审计表被清空，无法回溯测试点位。
 */
const cleanupRequested =
  process.env.E2E_CLEANUP === "1" ||
  process.env.E2E_CLEANUP === "true" ||
  process.env.E2E_KEEP_DATA === "0" ||
  process.env.E2E_KEEP_DATA === "false";

export const E2E_KEEP_DATA: boolean = !cleanupRequested;

/** 保留数据快照导出目录（gitignore 已覆盖 test-results/） */
export const E2E_ARTIFACT_DIR = "test-results/e2e-data";

/** 硬模式开关读取（E2E_REQUIRE_SERVER=1|true，CI job 显式注入）：环境缺口必须炸而不是静默 skip。
 * 不用裸 CI 变量——开发者本地 shell 常带 CI=true，会导致验收命令无法收集。 */
export function isE2EHardMode(): boolean {
  const flag = process.env.E2E_REQUIRE_SERVER;
  return flag === "1" || flag === "true";
}

/**
 * 从 `.env.local` 提取指定键（存在且当前 env 未设置时注入）。
 *
 * @param keys - 需要提取的环境变量名
 */
function loadLocalEnvKeys(keys: readonly string[]): void {
  let text: string;
  try {
    text = readFileSync(LOCAL_ENV_PATH, "utf8");
  } catch {
    return; // CI / 无本地 env 文件
  }
  for (const key of keys) {
    if (process.env[key] !== undefined) continue;
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- key 来自调用方常量清单
    const match = text.match(new RegExp(`^${key}=(.+)$`, "m"));
    if (match?.[1]) process.env[key] = match[1].trim().replace(/^"|"$/g, "");
  }
}

/** test-setup.ts 注入的占位 key（32 字节 0x07）——本地须替换为 .env.local 真值 */
function isTestSetupPlaceholderKey(value: string): boolean {
  const bytes = Buffer.from(value, "base64");
  return bytes.length === 32 && bytes.every((byte) => byte === 7);
}

loadLocalEnvKeys([
  "E2E_DATABASE_URL",
  "E2E_BASE_URL",
  "E2E_ORIGIN",
  "E2E_MAILPIT_API",
  "E2E_ADMIN_EMAIL",
  "E2E_ADMIN_PASSWORD",
  "E2E_MAILPIT_API",
  "E2E_SMTP_HOST",
  "E2E_SMTP_PORT",
  // 真实供应商凭据（本地 .env.local / CI secrets；禁止写入源码）
  "E2E_SMTP_PASSWORD",
  "E2E_SMTP_SERVER",
  "E2E_SMTP_USER",
  "E2E_SMTP_FROM",
  "E2E_SMTP_RECIPIENT",
  "E2E_SMS_ACCESS_KEY_ID",
  "E2E_SMS_ACCESS_KEY_SECRET",
  "E2E_ALIYUN_SMS_ACCESS_KEY_ID",
  "E2E_ALIYUN_SMS_ACCESS_KEY_SECRET",
  "E2E_SMS_DELIVERY_PHONES",
  "E2E_COS_IMG_ACCESS_KEY",
  "E2E_COS_IMG_SECRET_KEY",
  "E2E_COS_OTHER_ACCESS_KEY",
  "E2E_COS_OTHER_SECRET_KEY",
  "E2E_OSS_IMG_ACCESS_KEY",
  "E2E_OSS_IMG_SECRET_KEY",
  "E2E_OSS_OTHER_ACCESS_KEY",
  "E2E_OSS_OTHER_SECRET_KEY",
  "E2E_AGENT_MAIL_EMAIL",
  "E2E_REAL_INBOX",
  "EMAIL_CREDENTIALS_KEY",
]);
if (
  process.env.EMAIL_CREDENTIALS_KEY &&
  isTestSetupPlaceholderKey(process.env.EMAIL_CREDENTIALS_KEY)
) {
  // 占位值屏蔽了 .env.local 真 key：重读文件覆盖（服务进程用的是文件值）
  try {
    const raw = readFileSync(LOCAL_ENV_PATH, "utf8").match(/^EMAIL_CREDENTIALS_KEY=(.+)$/m);
    if (raw?.[1] && !isTestSetupPlaceholderKey(raw[1].trim())) {
      process.env.EMAIL_CREDENTIALS_KEY = raw[1].trim().replace(/^"|"$/g, "");
    }
  } catch {
    /* 无文件 → 保持占位（outbox 加密仍可用，但与服务端不一致由 ready 判定兜底） */
  }
}

/** E2E 数据库连接串：E2E_DATABASE_URL 优先，回退 DATABASE_URL（与 test-setup 兜底链一致）。 */
export function e2eDatabaseUrl(): string {
  return (
    process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://localhost:5432/test"
  );
}

/** 本地强制口径（A-55）：显式设置 E2E_DATABASE_URL 时，host 必须通过白名单。 */
export interface DatabasePolicyResult {
  ok: boolean;
  reason: string;
}

/**
 * 校验 E2E 数据库主机白名单。
 *
 * @returns ok=false 时附带人类可读原因（skip 文案直接引用）
 */
export function checkE2EDatabasePolicy(): DatabasePolicyResult {
  if (process.env.NODE_ENV === "production") {
    return { ok: false, reason: "NODE_ENV=production：E2E 拒绝在任何模式连接数据库" };
  }
  const url = e2eDatabaseUrl();
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return { ok: false, reason: `DATABASE_URL 无法解析：${url.slice(0, 40)}…` };
  }
  const allowed =
    host === "localhost" || host === "127.0.0.1" || host === "::1" || host.includes("e2e");
  if (!allowed) {
    return {
      ok: false,
      reason:
        `E2E 数据库主机「${host}」不在白名单（localhost/127.0.0.1/*e2e*）。` +
        "本地请设置 E2E_DATABASE_URL 指向专用库，禁止对 dev/生产库运行 E2E（A-55）",
    };
  }
  return { ok: true, reason: `E2E 数据库主机「${host}」通过白名单` };
}

/** e2eGate 结果：ready=false 时 specs 显式 skip（详见 reasons）。 */
export interface E2EGate {
  ready: boolean;
  reasons: string[];
}

/** 健康探针：GET {BASE_URL}/api/auth/ok（Bun.fetch 绕开 happy-dom 同源限制）。 */
async function probeServer(): Promise<boolean> {
  const fetchImpl: typeof fetch = typeof Bun !== "undefined" ? Bun.fetch : fetch;
  try {
    // 不用 AbortSignal.timeout：bun test preload 注册 happy-dom 后全局 AbortSignal 被替换，
    // Bun.fetch 会以 "signal is not of type AbortSignal" 拒绝（2026-10-30 实证）。
    const res = await withTimeout(fetchImpl(`${BASE_URL}/api/auth/ok`), 3_000);
    return res.status === 200;
  } catch {
    return false;
  }
}

/** 超时包装（Promise.race；不依赖全局 AbortSignal 实现——happy-dom preload 会替换全局类） */
export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

let gateCache: Promise<E2EGate> | null = null;

/**
 * E2E 可用性闸门（模块级缓存，单文件进程一次）。
 *
 * - 本地：服务不可达 / 数据库白名单不过 → ready=false，调用方 describe.skip；
 * - CI：同样缺口直接 throw（拒绝「假 skip」吞掉环境故障）。
 */
export async function e2eGate(): Promise<E2EGate> {
  gateCache ??= (async (): Promise<E2EGate> => {
    const reasons: string[] = [];
    const db = checkE2EDatabasePolicy();
    if (!db.ok) reasons.push(db.reason);
    const healthy = await probeServer();
    if (!healthy) reasons.push(`被测服务不可达：${BASE_URL}/api/auth/ok`);
    const ready = db.ok && healthy;
    if (!ready && isE2EHardMode()) {
      throw new Error(`E2E 硬模式（E2E_REQUIRE_SERVER）环境未就绪：${reasons.join("；")}`);
    }
    if (!ready) console.warn(`⏭️ e2eGate 未就绪（用例将显式 skip）：${reasons.join("；")}`);
    return { ready, reasons };
  })();
  return await gateCache;
}

/** 单调序号（同毫秒多实体去重）。 */
let emailSeq = 0;

/**
 * 构造 runId 命名空间邮箱（A-53）：`e2e-<runId>-<tag>-<seq>@e2e.test`。
 *
 * @param tag - 用例内唯一标签（小写字母数字-）
 */
export function e2eEmail(tag: string): string {
  emailSeq += 1;
  const cleanTag = tag.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  return `e2e-${E2E_RUN_ID}-${cleanTag}-${Date.now().toString(36)}${emailSeq}@e2e.test`;
}

/** 本次运行所有测试实体的统一前缀（SQL LIKE 精确匹配用）。 */
export const E2E_RUN_PREFIX = `e2e-${E2E_RUN_ID}-`;
