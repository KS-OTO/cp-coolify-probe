/**
 * GitHub App installation token 铸造工具（多成员 / 多仓库团队场景）
 *
 * 背景：团队以 org 级 GitHub App 作为 AI Agent 的统一身份，代理 issue / PR / push
 * 操作，不再共享人类账号或长期 personal access token。本脚本用 App 私钥签
 * RS256 JWT，换 1 小时有效的 installation token，并可按仓库收敛作用域。
 *
 * 用法：
 *   # 1) 注入 gh CLI（issue / PR / review / check 全部走 App 身份）
 *   export GH_TOKEN=$(bun run --silent gh:app-token)      # PowerShell: $env:GH_TOKEN = bun run --silent gh:app-token
 *   gh issue create ...
 *
 *   # 2) 作为 git credential helper（App 只支持 HTTPS 推送，不支持 SSH）
 *   git config --local credential.helper '!bun run --silent scripts/gh-app-token.ts --git-credential'
 *   git push
 *
 *   # 3) 收敛到单个仓库（多仓库团队推荐，最小权限）
 *   bun run gh:app-token -- --repo cp
 *
 * 环境变量（写在 .env.local，Bun 自动加载）：
 *   GH_APP_ID                 GitHub App ID（App 设置页首行）
 *   GH_APP_INSTALLATION_ID    Installation ID（org 安装一次即覆盖全部授权仓库）
 *   GH_APP_PRIVATE_KEY_PATH   .pem 私钥路径；**必须放在仓库之外**
 *   GH_APP_PRIVATE_KEY        私钥内容（与 PATH 二选一，适合 CI secrets）
 *   GH_APP_REPOSITORY         默认单仓作用域（可选）
 *   GH_APP_API_BASE           API 根，默认 https://api.github.com（仅 GHES 需覆盖）
 *
 * 设计约束：
 *   - stdout 只输出结果（token / credential / JSON），诊断一律走 stderr，
 *     否则 `export GH_TOKEN=$(...)` 与 git credential 协议会被污染。
 *   - 零新增依赖：JWT 用 node:crypto 的 RSA-SHA256 直接签，不引入 jose 等库。
 *   - token 缓存于 .agents/cache/（已 gitignore），过期前 5 分钟自动重铸。
 *     缓存文件等价于 1 小时有效的凭据，勿复制外传。
 */

import { createSign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { contractInput } from "@/lib/contract/input";
import { nonEmpty } from "@/lib/text";

/**
 * 仓库根目录。
 */
const REPO_ROOT = resolve(import.meta.dir, "..");

/**
 * token 缓存文件（`.agents/cache/` 已在 .gitignore 中）。
 */
const CACHE_FILE = join(REPO_ROOT, ".agents", "cache", "gh-app-token.json");

/**
 * 默认 API 根。
 */
const DEFAULT_API_BASE = "https://api.github.com";

/**
 * JWT 有效期（秒）；GitHub 上限 600 秒。
 */
const JWT_TTL_SECONDS = 540;

/**
 * JWT 签发时间回退量（秒），容忍本机时钟漂移。
 */
const JWT_BACKDATE_SECONDS = 60;

/**
 * 过期前多久重铸（毫秒）。
 */
const REFRESH_SKEW_MS = 300_000;

/**
 * 输出模式。
 */
type OutputMode = "token" | "git-credential" | "json";

/**
 * 缓存条目。
 */
interface TokenCache {
  token: string;
  expires_at: string;
  installation_id: string;
  repository: string | null;
}

/**
 * installation token 接口响应（仅取所需字段）。
 */
interface InstallationTokenResponse {
  token?: string;
  expires_at?: string;
  message?: string;
}

/**
 * 命令行选项。
 */
interface Options {
  mode: OutputMode;
  repository: string | null;
  useCache: boolean;
  help: boolean;
}

/**
 * 用法说明。
 */
const HELP = `GitHub App installation token 铸造工具

用法：bun run gh:app-token -- [选项]

选项：
  --env               输出裸 token（默认）
  --git-credential    输出 git credential helper 协议格式
  --json              输出 { token, expires_at, repository } JSON
  --repo <name>       把 token 作用域收敛到单个仓库（最小权限）
  --no-cache          忽略缓存，强制重铸
  --help              显示本说明

依赖环境变量：GH_APP_ID / GH_APP_INSTALLATION_ID / GH_APP_PRIVATE_KEY_PATH
（详见 .env.example 的 GitHub App 段）
`;

/**
 * 解析命令行参数。
 *
 * @param args - `process.argv.slice(2)`
 * @returns 解析后的选项
 */
function parseArgs(args: string[]): Options {
  let mode: OutputMode = "token";
  let repository: string | null = process.env.GH_APP_REPOSITORY?.trim() ?? null;
  let useCache = true;
  let help = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--git-credential") {
      mode = "git-credential";
    } else if (arg === "--json") {
      mode = "json";
    } else if (arg === "--env") {
      mode = "token";
    } else if (arg === "--no-cache") {
      useCache = false;
    } else if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--repo") {
      repository = args[index + 1] ?? null;
      index += 1;
    } else if (arg.startsWith("--repo=")) {
      repository = arg.slice("--repo=".length);
    } else if (arg === "get" || arg === "store" || arg === "erase") {
      // git credential helper 协议会传入子命令；本脚本无状态，忽略即可
      continue;
    } else {
      throw new Error(`未知参数：${arg}（用 --help 查看用法）`);
    }
  }

  return { mode, repository: repository?.trim() ?? null, useCache, help };
}

/**
 * 读取必填环境变量。
 *
 * @param name - 变量名
 * @returns 去掉首尾空白的值
 */
function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`缺少环境变量 ${name}（参考 .env.example 的 GitHub App 段）`);
  }
  return value;
}

/**
 * 读取 App 私钥：优先内联 PEM，其次文件路径。
 *
 * @returns PEM 文本
 */
function readPrivateKey(): string {
  const inline = process.env.GH_APP_PRIVATE_KEY?.trim();
  if (inline) {
    // CI secrets 常把真实换行转义成 \n
    return inline.replaceAll("\\n", "\n");
  }
  const configured = requireEnv("GH_APP_PRIVATE_KEY_PATH");
  const keyPath = configured.startsWith("~")
    ? join(homedir(), configured.slice(1))
    : resolve(configured);
  if (!existsSync(keyPath)) {
    throw new Error(`私钥文件不存在：${keyPath}`);
  }
  return readFileSync(keyPath, "utf8");
}

/**
 * base64url 编码。
 *
 * @param input - 待编码内容
 * @returns base64url 字符串
 */
function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

/**
 * 用 App 私钥签发 RS256 JWT。
 *
 * @param appId - App ID（作为 `iss`）
 * @param privateKey - PEM 私钥
 * @returns 紧凑序列化 JWT
 */
function createAppJwt(appId: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64Url(
    JSON.stringify({ iat: now - JWT_BACKDATE_SECONDS, exp: now + JWT_TTL_SECONDS, iss: appId }),
  );
  const signingInput = `${header}.${payload}`;
  const signature = createSign("RSA-SHA256").update(signingInput).sign(privateKey);
  return `${signingInput}.${base64Url(signature)}`;
}

/**
 * 读取未过期的缓存条目。
 *
 * @param installationId - 当前 installation
 * @param repository - 当前仓库作用域
 * @returns 命中则返回条目，否则 null
 */
function readCache(installationId: string, repository: string | null): TokenCache | null {
  if (!existsSync(CACHE_FILE)) {
    return null;
  }
  try {
    const cached = contractInput<TokenCache>(JSON.parse(readFileSync(CACHE_FILE, "utf8")));
    if (cached.installation_id !== installationId || cached.repository !== repository) {
      return null;
    }
    if (Date.parse(cached.expires_at) - REFRESH_SKEW_MS <= Date.now()) {
      return null;
    }
    return cached;
  } catch {
    return null;
  }
}

/**
 * 写入缓存（权限 0600，非 Windows 生效）。
 *
 * @param entry - 缓存条目
 */
function writeCache(entry: TokenCache): void {
  mkdirSync(dirname(CACHE_FILE), { recursive: true });
  writeFileSync(CACHE_FILE, `${JSON.stringify(entry, null, 2)}\n`, { mode: 0o600 });
}

/**
 * 把 API 失败翻译成可执行的提示。
 *
 * @param status - HTTP 状态码
 * @param message - 响应中的 message 字段
 * @param repository - 请求的单仓作用域
 * @returns 面向使用者的错误描述
 */
function describeFailure(
  status: number,
  message: string | undefined,
  repository: string | null,
): string {
  const hints: Record<number, string> = {
    401: "GH_APP_ID 与私钥不匹配，或私钥不是有效的 PEM（须为 pkcs8/pkcs1）",
    403: "App 未授予所需 repository 权限，或该仓库不在 installation 授权范围内",
    404: "GH_APP_INSTALLATION_ID 错误，或 App 已从组织卸载",
    422: repository
      ? `仓库 ${repository} 不在该 installation 的授权范围内`
      : "请求体非法（repositories 校验失败）",
  };
  const hint = hints[status];
  return `GitHub API ${status}：${message ?? "无响应体"}${hint ? `\n  → ${hint}` : ""}`;
}

/**
 * 调用 GitHub API 铸造 installation token。
 *
 * @param installationId - Installation ID
 * @param repository - 单仓作用域；null 表示 installation 全范围
 * @returns token 与过期时间
 */
async function mintInstallationToken(
  installationId: string,
  repository: string | null,
): Promise<{ token: string; expiresAt: string }> {
  const appId = requireEnv("GH_APP_ID");
  const apiBase = nonEmpty(process.env.GH_APP_API_BASE?.trim(), DEFAULT_API_BASE).replace(
    /\/+$/,
    "",
  );
  const jwt = createAppJwt(appId, readPrivateKey());

  const response = await fetch(`${apiBase}/app/installations/${installationId}/access_tokens`, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${jwt}`,
      "user-agent": "moatbit-cp-agent",
      "x-github-api-version": "2022-11-28",
      ...(repository ? { "content-type": "application/json" } : {}),
    },
    ...(repository ? { body: JSON.stringify({ repositories: [repository] }) } : {}),
  });

  const body = contractInput<InstallationTokenResponse>(await response.json().catch(() => ({})));
  if (!response.ok || !body.token || !body.expires_at) {
    throw new Error(describeFailure(response.status, body.message, repository));
  }
  return { token: body.token, expiresAt: body.expires_at };
}

/**
 * 按模式输出结果。stdout 只承载结果本身。
 *
 * @param entry - 有效 token 条目
 * @param mode - 输出模式
 */
function emit(entry: TokenCache, mode: OutputMode): void {
  if (mode === "git-credential") {
    process.stdout.write(`username=x-access-token\npassword=${entry.token}\n`);
    return;
  }
  if (mode === "json") {
    process.stdout.write(
      `${JSON.stringify({ token: entry.token, expires_at: entry.expires_at, repository: entry.repository })}\n`,
    );
    return;
  }
  process.stdout.write(`${entry.token}\n`);
}

/**
 * 主流程：解析参数 → 命中缓存或重铸 → 按模式输出。
 */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  const installationId = requireEnv("GH_APP_INSTALLATION_ID");
  let entry = options.useCache ? readCache(installationId, options.repository) : null;
  const fromCache = entry !== null;

  if (!entry) {
    const minted = await mintInstallationToken(installationId, options.repository);
    entry = {
      token: minted.token,
      expires_at: minted.expiresAt,
      installation_id: installationId,
      repository: options.repository,
    };
    writeCache(entry);
  }

  emit(entry, options.mode);
  console.error(
    `[gh-app-token] source=${fromCache ? "cache" : "minted"} scope=${options.repository ?? "installation"} expires=${entry.expires_at}`,
  );
}

try {
  await main();
} catch (error) {
  console.error(`\n[gh-app-token] ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
