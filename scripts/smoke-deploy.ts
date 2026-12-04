/**
 * 部署冒烟脚本（issue #72 · P2「部署后冒烟脚本化」）
 *
 * 对任意 `--base <url>` 环境执行**只读**检查矩阵（全部 GET/HEAD，零写操作），
 * 产出 Markdown 报告（stdout，可选 `--out <file>` 落盘）：
 *
 * 1. DNS 解析（A 记录清单）
 * 2. TLS 证书（颁发者 / 有效期 / 剩余天数，node:tls 直连探测）
 * 3. HSTS 响应头（/）
 * 4. `/api/health`（status/version/buildTime，version 与本地 version.json 对比）
 * 5. `/api-docs` 匿名访问（现网语义 307 → 登录页；#74 将收口其近名/重定向语义）
 * 6. `/openapi.json` 匿名访问（期望 401）
 * 7. 近名 / 负向路径清单（状态码如实记录；**期望值依赖 #74 修复**，当前仅采基线）
 * 8. locale 收敛（无前缀路径 → /{locale}/ 前缀，白名单 zh-CN / zh-HK / en）
 * 9. EdgeOne / CDN 缓存命中头（x-cache / eo-cache-status 等，存在则记录）
 *
 * 用法：
 *   bun run smoke:deploy -- --base https://appcp-cn-dev.api.18bit.cn
 *   bun run smoke:deploy -- --base https://... --out smoke-report.md
 *
 * 退出码：0 = 基址可达并完成检查（个别检查项失败只体现在报告中）；
 * 1 = 基址不可达（无法产出有效报告）。
 *
 * @remarks
 * 独立验收约定（issue #72）：冒烟须由非实施人在非服务器网络环境执行，
 * 报告带时间戳留痕（PR / issue 附件）——本脚本即该证据的标准化生产工具。
 */
import { lookup } from "node:dns/promises";
import { connect as tlsConnect, type PeerCertificate } from "node:tls";

import { contractInput } from "@/lib/contract/input";

/** 应用语言白名单（与 src/lib/i18n/locales.ts 一致；脚本独立运行不 import src） */
const APP_LOCALES = ["zh-CN", "zh-HK", "en"] as const;

/** 单请求超时（ms）；公网 + CDN 链路取宽裕值 */
const REQUEST_TIMEOUT_MS = 15_000;

/** 单项检查结果 */
interface CheckResult {
  /** 检查项中文名 */
  name: string;
  /** 结果：ok=符合期望 / warn=与期望有偏差或信息不全 / fail=不可用 / info=基线记录 */
  level: "ok" | "warn" | "fail" | "info";
  /** 单行 Markdown 明细（已转义竖线） */
  detail: string;
}

/** 命令行参数（--base 必填；--out 可选） */
function parseArgs(): { base: string; out: string | null } {
  const args = process.argv.slice(2);
  let base = "";
  let out: string | null = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--base") base = (args[i + 1] ?? "").trim();
    if (args[i] === "--out") out = (args[i + 1] ?? "").trim() || null;
  }
  if (!base) {
    console.error("用法: bun run smoke:deploy -- --base <url> [--out <file>]");
    process.exit(1);
  }
  return { base: base.replace(/\/+$/, ""), out };
}

/** 只读 GET（manual redirect，不跟随；超时保护） */
async function get(url: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(url, {
    method: "GET",
    redirect: "manual",
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

/** 表格单元格转义（竖线） */
function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** DNS 解析检查 */
async function checkDns(hostname: string): Promise<CheckResult> {
  try {
    const records = await lookup(hostname, { all: true });
    const list = records.map((r) => `${r.address}(${r.family})`).join(", ");
    return {
      name: "DNS 解析",
      level: records.length > 0 ? "ok" : "fail",
      detail: `${records.length} 条记录: ${list}`,
    };
  } catch (error) {
    return {
      name: "DNS 解析",
      level: "fail",
      detail: `解析失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** TLS 证书检查（https 才执行；直连 SNI 探测后立即断开，零应用层请求） */
async function checkTls(url: URL): Promise<CheckResult | null> {
  if (url.protocol !== "https:") {
    return {
      name: "TLS 证书",
      level: "info",
      detail: "目标为 http 端点，跳过证书探测",
    };
  }
  const hostname = url.hostname;
  try {
    const { promise: certPromise, resolve, reject } = Promise.withResolvers<PeerCertificate>();
    const socket = tlsConnect({ host: hostname, port: 443, servername: hostname }, () => {
      const peer = socket.getPeerCertificate();
      resolve(peer);
      socket.destroy();
    });
    socket.on("error", reject);
    socket.setTimeout(REQUEST_TIMEOUT_MS, () => {
      socket.destroy(new Error("TLS 握手超时"));
    });
    const cert = await certPromise;
    const validTo = new Date(cert.valid_to);
    const daysLeft = Math.floor((validTo.getTime() - Date.now()) / 86_400_000);
    const issuer = cert.issuer?.O;
    return {
      name: "TLS 证书",
      level: daysLeft > 14 ? "ok" : daysLeft > 0 ? "warn" : "fail",
      detail: `颁发者=${typeof issuer === "string" ? issuer : "未知"} 到期=${validTo.toISOString().slice(0, 10)} 剩余=${daysLeft}天`,
    };
  } catch (error) {
    return {
      name: "TLS 证书",
      level: "warn",
      detail: `探测失败: ${error instanceof Error && error.message ? error.message : String(error) || "未知错误"}`,
    };
  }
}

/** 从响应头提取 CDN/EdgeOne 缓存命中标记 */
function extractCacheHeaders(headers: Headers): string {
  const keys = [
    "x-cache",
    "eo-cache-status",
    "x-eo-cacheres",
    "eo-log-uuid",
    "cf-cache-status",
    "x-vercel-cache",
    "age",
  ];
  const hits = keys
    .map((k) => (headers.get(k) ? `${k}=${headers.get(k)}` : null))
    .filter((v): v is string => v !== null);
  return hits.length > 0 ? hits.join("; ") : "未检测到缓存命中头";
}

/** 主流程：逐项检查 → 汇总 Markdown */
async function main(): Promise<void> {
  const { base, out } = parseArgs();
  const url = new URL(base);
  const lines: string[] = [];

  lines.push(`# 部署冒烟报告（只读矩阵）`);
  lines.push("");
  lines.push(`- **目标**: ${base}`);
  lines.push(`- **执行时间**: ${new Date().toISOString()}（独立验收证据，请附带执行环境说明）`);
  lines.push(
    `- **说明**: 全部为 GET/HEAD 只读探测；近名/负向路径期望值依赖 #74 修复，当前为基线采集`,
  );
  lines.push("");
  lines.push(`## 检查矩阵`);
  lines.push("");
  lines.push(`| 检查项 | 结果 | 明细 |`);
  lines.push(`| ------ | ---- | ---- |`);

  const emit = (r: CheckResult) =>
    lines.push(`| ${cell(r.name)} | ${r.level.toUpperCase()} | ${cell(r.detail)} |`);

  // 1. DNS
  const dns = await checkDns(url.hostname);
  emit(dns);

  // 2. TLS
  const tls = await checkTls(url);
  if (tls) emit(tls);

  // 3-9. HTTP 矩阵；首个请求失败 → 基址不可达，直接终止
  let root: Response;
  const rootHeaders: Record<string, string> = { "user-agent": "smoke-deploy/1.0 (read-only)" };
  try {
    root = await get(base, rootHeaders);
  } catch (error) {
    lines.push(
      `| 基址可达性 | FAIL | ${cell(error instanceof Error ? error.message : String(error))} |`,
    );
    lines.push("");
    lines.push(`> **结论：目标不可达，无法完成冒烟（网络受限或服务未部署）。未做任何重试轰炸。**`);
    const report = lines.join("\n");
    console.log(report);
    if (out) await Bun.write(out, `${report}\n`);
    process.exit(1);
  }

  // 3. 首页 + HSTS + 缓存头
  const hsts = root.headers.get("strict-transport-security");
  emit({
    name: "首页可达",
    level: root.status < 400 || [301, 302, 307, 308].includes(root.status) ? "ok" : "warn",
    detail: `GET / → ${root.status} ${root.headers.get("location") ?? "(无跳转)"}`,
  });
  emit({
    name: "HSTS",
    level: hsts ? "ok" : "warn",
    detail:
      hsts ?? "未返回 strict-transport-security（经 CDN 时可能被剥离，建议核对 EdgeOne 配置）",
  });
  emit({
    name: "CDN 缓存命中头（首页）",
    level: "info",
    detail: extractCacheHeaders(root.headers),
  });

  // 4. /api/health（version 与本地 version.json 对比）
  try {
    const health = await get(`${base}/api/health`);
    const localVersion = contractInput<{ version: string }>(
      await Bun.file(new URL("../version.json", import.meta.url)).json(),
    );
    if (health.status !== 200) {
      emit({ name: "/api/health", level: "fail", detail: `HTTP ${health.status}` });
    } else {
      const payload = contractInput<{
        status: string;
        version: string;
        db: string;
        buildTime: string | null;
      }>(await health.json());
      const match = payload.version === localVersion.version;
      emit({
        name: "/api/health",
        level: payload.status === "ok" && payload.db === "ok" && match ? "ok" : "warn",
        detail:
          `status=${payload.status} db=${payload.db} version=${payload.version}` +
          `（本地 version.json=${localVersion.version}${match ? "，一致" : "，**不一致**"}）` +
          ` buildTime=${payload.buildTime ?? "未注入 APP_BUILD_TIME"}`,
      });
    }
  } catch (error) {
    emit({
      name: "/api/health",
      level: "fail",
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // 5. /api-docs 匿名（现网语义：307 → 登录页；近名路径语义归 #74）
  try {
    const docs = await get(`${base}/api-docs`, { accept: "text/html" });
    const location = docs.headers.get("location") ?? "";
    const ok = [301, 302, 307, 308].includes(docs.status) && location.includes("/auth/sign-in");
    emit({
      name: "/api-docs 匿名守卫",
      level: ok ? "ok" : "warn",
      detail: `GET /api-docs → ${docs.status} ${location || "(无跳转)"}（期望 30x → /{locale}/auth/sign-in；近名路径语义依赖 #74）`,
    });
  } catch (error) {
    emit({
      name: "/api-docs 匿名守卫",
      level: "fail",
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // 6. /openapi.json 匿名（期望 401）
  try {
    const spec = await get(`${base}/openapi.json`);
    emit({
      name: "/openapi.json 匿名守卫",
      level: spec.status === 401 ? "ok" : "warn",
      detail: `GET /openapi.json → ${spec.status}（期望 401）`,
    });
  } catch (error) {
    emit({
      name: "/openapi.json 匿名守卫",
      level: "fail",
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // 7. 近名 / 负向路径（基线采集；期望值依赖 #74 修复后统一 404 语义）
  const negativePaths = ["/api-doc", "/api-docss", "/openapi.jso", "/dashboardd", "/foo.bar"];
  for (const path of negativePaths) {
    try {
      const res = await get(`${base}${path}`);
      emit({
        name: `负向路径 ${path}`,
        level: "info",
        detail: `→ ${res.status}${res.headers.get("location") ? ` → ${res.headers.get("location")}` : ""}（依赖 #74 修复后的期望值）`,
      });
    } catch (error) {
      emit({
        name: `负向路径 ${path}`,
        level: "warn",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // 8. locale 收敛（无前缀 → 白名单前缀；Accept-Language 驱动）
  const localeProbes: Array<[string, Record<string, string>]> = [
    ["/dashboard", {}],
    ["/auth/sign-in", {}],
    ["/dashboard", { "accept-language": "en-US,en;q=0.9" }],
    ["/dashboard", { "accept-language": "zh-HK" }],
  ];
  for (const [path, headers] of localeProbes) {
    try {
      const res = await get(`${base}${path}`, { ...rootHeaders, ...headers });
      const location = res.headers.get("location") ?? "";
      const converged = APP_LOCALES.some((l) => location.startsWith(`/${l}/`));
      emit({
        name: `locale 收敛 ${path}${headers["accept-language"] ? ` (${headers["accept-language"]})` : ""}`,
        level: converged ? "ok" : "warn",
        detail: `${res.status} → ${location || "(无跳转)"}（期望 30x → /{locale}/ 前缀）`,
      });
    } catch (error) {
      emit({
        name: `locale 收敛 ${path}`,
        level: "warn",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }

  lines.push("");
  lines.push(`## 结论`);
  lines.push("");
  const fails = (lines.join("\n").match(/\| FAIL \|/g) ?? []).length;
  lines.push(
    fails > 0
      ? `存在 ${fails} 项 FAIL——请核对上方明细；负向路径项为 #74 修复前基线，不计入验收结论。`
      : `全部检查完成，无 FAIL 项；负向路径项为 #74 修复前基线采集。`,
  );

  const report = lines.join("\n");
  console.log(report);
  if (out) {
    await Bun.write(out, `${report}\n`);
    console.error(`\n报告已写入: ${out}`);
  }
}

await main();
