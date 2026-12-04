import process from "node:process";

import { contractInput } from "@/lib/contract/input";

/**
 * 类型感知 lint 报告（oxlint --type-aware，oxlint-tsgolint 后端）。
 *
 * @remarks
 * - 作用域：**生产代码**。测试文件（`*.test.*` / `tests/**` / `test-setup.ts`）不参与类型感知——
 *   测试内大量 `mock.module`（返回 Promise 的同步 API）与构造型断言是固有噪音，
 *   非类型感知规则仍由 `bun run lint` 全量覆盖。
 * - 默认 advisory（退出码恒 0，用于周期性盘点）；`--strict` 命中即退出 1（门禁用）。
 * - `--gate` 只对「缺陷类」规则阻断（bug 类 + data 层 no-unsafe），存量风格类不阻断。
 * - `--changed` 仅检查变更的代码文件，diff 基线取 `LINT_TYPES_BASE`（默认 HEAD）。
 * - 阶段 0 已永久关闭 6 条主观风格规则，口径见 issue #201 与 CI 部署手札 §16.7。
 */

/** 缺陷类规则：一旦命中即为阻断项（issue #201 阶段 2） */
const GATE_RULES = new Set([
  "typescript(no-floating-promises)",
  "typescript(await-thenable)",
  "typescript(unbound-method)",
  "typescript(no-misused-promises)",
  "typescript(no-deprecated)",
  "typescript(only-throw-error)",
  "typescript(prefer-promise-reject-errors)",
  "typescript(use-unknown-in-catch-callback-variable)",
]);

/** data 层零容忍规则（issue #201 验收：src/data/** 无 unsafe 断言） */

const IGNORES = [
  "node_modules",
  ".next",
  "docs/**",
  "public/vendor/**",
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*.spec.ts",
  "**/*.spec.tsx",
  "tests/**",
  "test-setup.ts",
  "**/test-utils.ts",
];

const argv = new Set(process.argv.slice(2));
const strict = argv.has("--strict");
const gate = argv.has("--gate");
const changedOnly = argv.has("--changed");

/**
 * 取本次变更的代码文件（相对 `LINT_TYPES_BASE` 基线）。
 *
 * @returns 仓库相对路径列表；git 失败或基线不可用时返回空数组
 */
function changedFiles(): string[] {
  const base = process.env.LINT_TYPES_BASE ?? "HEAD";
  const proc = Bun.spawnSync(["git", "diff", "--name-only", "--diff-filter=ACMR", base], {
    stdout: "pipe",
    stderr: "inherit",
  });
  if (proc.exitCode !== 0) return [];
  return new TextDecoder()
    .decode(proc.stdout)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !isExcluded(line));
}

/** 作用域外路径模式（测试面 / 文档 / 生成物） */
const EXCLUDED_PATTERNS = [
  /\.(test|spec)\.(ts|tsx)$/,
  /^tests\//,
  /^test-setup\.ts$/,
  /\/test-utils\.ts$/,
  /^docs\//,
  /^public\/vendor\//,
];

/**
 * 判定变更文件是否落在类型感知作用域外（测试面 / 文档 / 生成物）。
 *
 * @param file - 仓库相对路径
 * @returns 需要排除时为 `true`
 */
function isExcluded(file: string): boolean {
  return EXCLUDED_PATTERNS.some((pattern) => pattern.test(file));
}

const changed = changedOnly ? changedFiles() : [];
if (changedOnly && changed.length === 0) {
  console.log("类型感知 lint：无变更文件，跳过");
  process.exit(0);
}

const args = ["bunx", "oxlint", "--type-aware", "--format", "json"];
for (const pattern of IGNORES) args.push("--ignore-pattern", pattern);
if (changed.length > 0) args.push(...changed);

const proc = Bun.spawn(args, { cwd: process.cwd(), stdout: "pipe", stderr: "inherit" });
const raw = await new Response(proc.stdout).text();
await proc.exited;

type Diag = { code: string; filename: string };
type Report = { diagnostics?: Diag[] };

let report: Report;
try {
  report = contractInput<Report>(JSON.parse(raw));
} catch {
  console.error("❌ oxlint 输出无法解析为 JSON（可能类型感知后端未安装或崩溃）");
  process.exit(0);
}

const counts = new Map<string, number>();
for (const d of report.diagnostics ?? []) counts.set(d.code, (counts.get(d.code) ?? 0) + 1);

const rows = [...counts.entries()].toSorted((a, b) => b[1] - a[1]);
const total = rows.reduce((sum, [, n]) => sum + n, 0);
const isDataUnsafe = (d: Diag): boolean =>
  d.code.includes("typescript(no-unsafe-") && d.filename.startsWith("src/data/");
const gateHits = (report.diagnostics ?? []).filter(
  (d) => GATE_RULES.has(d.code) || isDataUnsafe(d),
);

console.log(
  `类型感知 lint（${strict || gate ? "blocking" : "advisory"}${changedOnly ? `，变更 ${changed.length} 文件` : ""}）：${total} 条 / ${rows.length} 条规则`,
);
for (const [rule, n] of rows.slice(0, 30)) console.log(`  ${String(n).padStart(6)}  ${rule}`);
if (rows.length > 30) console.log(`  …另有 ${rows.length - 30} 条规则未列出`);

if (gateHits.length > 0) {
  console.error(`❌ 类型感知门禁命中 ${gateHits.length} 条缺陷类问题：`);
  for (const hit of gateHits.slice(0, 20)) console.error(`  ${hit.code}  ${hit.filename}`);
}

const blockedByStrict = strict && total > 0;
const blockedByGate = gate && gateHits.length > 0;
if (blockedByStrict || blockedByGate) process.exit(1);
