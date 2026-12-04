/**
 * 门禁：禁止在 App API 面新增 `ORPCError("<自定义码>")` 字面量（契约 C-02 的实施护栏）。
 *
 * 背景（`docs/audit/review-test.md` G-3）：仓内已有 **54 处** `ORPCError("<NAME>")`
 * 字面量，且同义不同名（`INTERNAL_ERROR` vs `INTERNAL_SERVER_ERROR`）已经漂移；
 * 它们是 CP 管理面（oRPC 面板）的历史写法，**不是** App API 的响应契约。
 *
 * 规则：
 * 1. `src/extensions/internal/**`（App API 面，`admin-*` 除外）**禁止**使用
 *    `ORPCError` 字面量 —— 必须抛带 `EC-nn` 的业务错误，由信封层统一映射；
 * 2. 其余目录允许**既有**名字（`LEGACY_NAMES` 冻结集合），出现新名字即失败；
 * 3. 字面量三种引号都算（单引号/双引号/模板串）；常量引用（`ORPCError(CODES.x)`）
 *    不判违规但计入扫描面，避免「改了引号就隐身」（Wave 3 裁定 P0-4d）；
 * 4. `--list` 打印当前所有字面量分布，便于人工评审。
 *
 * 配套命令：`bun run contract:orpc-codes`
 */

import { join, relative, resolve, sep } from "node:path";

import { Glob } from "bun";

const REPO_ROOT = resolve(import.meta.dir, "..", "..");
const SRC_ROOT = join(REPO_ROOT, "src");

/**
 * App API 面根目录（该面下不得新增 `ORPCError` 字面量）。
 *
 * 2026-11-22 修正：原值 `src/extensions/app/` 在仓内不存在，规则 1 从未生效
 * （`docs/audit/api-docs-review-2026-11-22.md` P0-8）。真实 App 面是
 * `src/extensions/internal/**` 中**非** `admin-*` 的文件——`admin-*` 是 CP 管理面
 * （oRPC 面板），历史遗留字面量在此继续冻结。
 */
const APP_SURFACE_ROOT = "src/extensions/internal/";

/**
 * App 面遗留字面量的**临时**豁免（只减不增）。
 *
 * `rule-data` 域仍在抛遗留名，由 `src/server/app-rest/handler.ts` 的
 * `RULE_DATA_ERROR_STATUS_MAP` 映射为 EC 状态码；换成 `EC-nn` 会改动对外
 * `code` 字段，需与 APP 侧同步，故登记豁免而不是静默放行。
 * 新增文件一律不得进入本表。
 */
const APP_SURFACE_LEGACY_ALLOWLIST = new Set([
  "src/extensions/internal/rule-data/procedures.ts",
  "src/extensions/internal/rule-data/read-rate-limit.ts",
]);

/**
 * 历史遗留名字（冻结）：新增名字必须先在评审中登记，否则说明又造了一套码。
 * 名字只用于日志检索，不作为端侧分支依据。
 */
const LEGACY_NAMES = new Set([
  "BAD_REQUEST",
  "CONFLICT",
  "FORBIDDEN",
  "INTERNAL_ERROR",
  "INTERNAL_SERVER_ERROR",
  "NOT_FOUND",
  "QUOTA_EXCEEDED",
  "RATE_LIMITED",
  "STORAGE_UNAVAILABLE",
  "TIMEOUT",
  "UNAUTHORIZED",
  "VALIDATION_ERROR",
]);

/** 匹配 `ORPCError("NAME"` / `ORPCError('NAME'` / ``ORPCError(`NAME` ``（跨行安全） */
const LITERAL_PATTERN = /ORPCError\(\s*["'`]([A-Z0-9_]+)["'`]/g;

/** 匹配 `ORPCError(CONST.x`（常量引用，例如已注册的 `STATS_ERROR_CODES.*`） */
const REFERENCE_PATTERN = /ORPCError\(\s*([A-Za-z_$][\w$.]*)/g;

/** 扫描命中：字面量名或常量引用表达式。 */
export interface Finding {
  /** 行号（1 起） */
  line: number;
  /** `literal` 为引号字面量；`reference` 为常量引用 */
  kind: "literal" | "reference";
  /** 字面量名或引用表达式 */
  name: string;
}

/**
 * 扫描单份源码文本。
 *
 * 常量引用与字面量互斥：同一处 `ORPCError(...)` 先按字面量匹配，未命中才记引用。
 *
 * @param text - 源码文本
 * @returns 命中列表（按行序）
 */
export function scanSource(text: string): Finding[] {
  const findings: Finding[] = [];
  for (const match of text.matchAll(LITERAL_PATTERN)) {
    const name = match[1] ?? "";
    findings.push({ line: nameLine(text, match, name), kind: "literal", name });
  }
  // REFERENCE_PATTERN 只匹配以标识符开头的首参，引号字面量天然不命中
  for (const match of text.matchAll(REFERENCE_PATTERN)) {
    const name = match[1] ?? "";
    findings.push({ line: nameLine(text, match, name), kind: "reference", name });
  }
  return findings.toSorted((a, b) => a.line - b.line);
}

/**
 * 定位捕获到的名字所在行（`ORPCError(` 与字面量可能不同行）。
 *
 * @param text - 源码文本
 * @param match - 正则命中
 * @param name - 捕获到的名字
 * @returns 行号
 */
function nameLine(text: string, match: RegExpMatchArray, name: string): number {
  const start = match.index ?? 0;
  return lineOf(text, start + match[0].lastIndexOf(name));
}

/**
 * 把字符偏移换算成 1 起的行号。
 *
 * @param text - 源码文本
 * @param index - 字符偏移
 * @returns 行号
 */
function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

/**
 * 收集 src 下所有命中。
 *
 * @returns 命中列表
 */
async function collect(): Promise<Array<Finding & { file: string }>> {
  const findings: Array<Finding & { file: string }> = [];
  const glob = new Glob("**/*.ts");
  for await (const rel of glob.scan({ cwd: SRC_ROOT, followSymlinks: false })) {
    if (rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")) continue;
    const path = join(SRC_ROOT, rel);
    const text = await Bun.file(path).text();
    if (!text.includes("ORPCError(")) continue;
    const repoPath = relative(REPO_ROOT, path).split(sep).join("/");
    for (const finding of scanSource(text)) findings.push({ ...finding, file: repoPath });
  }
  return findings;
}

/**
 * 判断文件是否属于 App API 面（`src/extensions/internal/**` 且非 `admin-*`）。
 *
 * @param file - 相对仓库根的路径（`/` 分隔）
 * @returns 属于 App 面时 `true`
 */
export function isAppSurface(file: string): boolean {
  if (!file.startsWith(APP_SURFACE_ROOT)) return false;
  const base = file.slice(file.lastIndexOf("/") + 1);
  return !base.startsWith("admin-");
}

/**
 * 依规则判定命中是否为违规。
 *
 * @param finding - 单条命中
 * @param file - 所属文件（相对仓库根，`/` 分隔）
 * @returns 违规说明；合规时 `null`
 */
export function judge(finding: Finding, file: string): string | null {
  if (finding.kind === "reference") return null;
  if (APP_SURFACE_LEGACY_ALLOWLIST.has(file)) return null;
  if (isAppSurface(file)) {
    return `${file}:${finding.line} App API 面禁止 ORPCError 字面量（改抛 EC 业务错误）`;
  }
  if (!LEGACY_NAMES.has(finding.name)) {
    return `${file}:${finding.line} 未登记的错误名 "${finding.name}"（先评审，再加进 LEGACY_NAMES）`;
  }
  return null;
}

async function main(): Promise<void> {
  const findings = await collect();

  if (process.argv.includes("--list")) {
    const byName = new Map<string, number>();
    for (const f of findings) {
      if (f.kind !== "literal") continue;
      byName.set(f.name, (byName.get(f.name) ?? 0) + 1);
    }
    for (const [name, count] of [...byName].toSorted((a, b) => b[1] - a[1])) {
      console.log(`${String(count).padStart(3)}  ${name}`);
    }
    const references = findings.filter((f) => f.kind === "reference").length;
    console.log(
      `\n合计 ${findings.length} 处（字面量 ${findings.length - references} / 常量引用 ${references}）`,
    );
    process.exit(0);
  }

  const problems = findings.map((f) => judge(f, f.file)).filter((p): p is string => p !== null);

  if (problems.length > 0) {
    for (const p of problems) console.log(`  ✗ ${p}`);
    console.error(`\n❌ 错误名字面量门禁失败：${problems.length} 处`);
    process.exit(1);
  }
  const references = findings.filter((f) => f.kind === "reference").length;
  console.log(
    `✓ 错误名字面量门禁通过（字面量 ${findings.length - references} 处、常量引用 ${references} 处）`,
  );
}

if (import.meta.main) await main();
