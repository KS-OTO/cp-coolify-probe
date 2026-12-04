/**
 * 单文件级覆盖率门禁（issue #36）
 *
 * 口径（项目规则 §原则四）：
 * - 函数覆盖必须 **100%**（`FNH === FNF`；无函数文件的条目跳过该维度）
 * - 行覆盖必须 **> 90%**（严格大于，`LH / LF > 0.9`）
 *
 * 与聚合门禁（CI `Enforce coverage` 的 84%/78%）互补：聚合阈值无法发现
 * 「单文件 0%~20% 而整仓仍 84%+」的盲区（历史上 `rich-text-editor` 5.3%、
 * `carousel` 4.9% 均由此逃逸）。
 *
 * 用法：
 * ```bash
 * # 仅校验本次改动涉及的源码文件（棘轮：新代码不得低于标准）——CI/check:ci 使用
 * bun run scripts/check-coverage-per-file.ts --changed
 *
 * # 仓库级全量报告（用于存量收口排期；存量违规会以非零退出暴露）
 * bun run scripts/check-coverage-per-file.ts --all
 * ```
 *
 * 环境变量：
 * - `GIT_BASE_BRANCH`：`--changed` 的比较基线（默认 `origin/main`）
 *
 * @remarks
 * 排除口径与 Codecov `ignore` 对齐：测试文件、`tests/`、`scripts/`、
 * 生成物（`.intlayer/`、`src/lib/openapi/generated/`）、类型声明。
 * 目标文件**未出现在 lcov**（未被任何测试加载）按违规处理——这类文件
 * 通常是死代码或测试盲区，不应静默通过。
 * 判定核心见 `./lib/coverage-gate.ts`（lcov 解析 / 改动枚举 / 阈值判定）。
 */
import { existsSync } from "node:fs";

import {
  FUNC_THRESHOLD_PCT,
  judge,
  LINE_THRESHOLD_PCT,
  listChangedSourceFiles,
  parseLcov,
  type Violation,
} from "./lib/coverage-gate";

const args = process.argv.slice(2);
const mode: "changed" | "all" = args.includes("--all") ? "all" : "changed";
const lcovIndex = args.indexOf("--lcov");
const lcovPath = (lcovIndex >= 0 ? args[lcovIndex + 1] : undefined) ?? "coverage/lcov.info";
const baseIndex = args.indexOf("--base");
const base =
  (baseIndex >= 0 ? args[baseIndex + 1] : undefined) ??
  process.env.GIT_BASE_BRANCH ??
  "origin/main";

if (!existsSync(lcovPath)) {
  console.error(`❌ 未找到 lcov 报告：${lcovPath}`);
  console.error("   先运行：bun test src --isolate --coverage --coverage-reporter=lcov");
  process.exit(2);
}

const coverage = parseLcov(lcovPath);
const changedFiles = mode === "all" ? [] : listChangedSourceFiles(base).toSorted();
// 对抗审计 H 组 P0-4c：空 diff（如 CI 在 push 事件下 HEAD == origin/main）会让
// `--changed` 变成「受检 0 文件 → 通过」。空集不是「没有风险」，而是「无法判定」，
// 故自动降级为全量检查——宁可慢，也不给零覆盖开门。
const emptyDiff = mode === "changed" && changedFiles.length === 0;
const effectiveMode: "changed" | "all" = mode === "all" || emptyDiff ? "all" : "changed";
if (emptyDiff) {
  console.log(
    `⚠ 改动集为空（基线 ${base} 与 HEAD 无差异），` +
      "无法判定改动风险 → 自动降级为仓库全量检查（--all 口径）",
  );
}
const targets = effectiveMode === "all" ? [...coverage.keys()].toSorted() : changedFiles;

const violations: Violation[] = [];
const missing: string[] = [];

for (const path of targets) {
  const cov = coverage.get(path);
  if (!cov) {
    missing.push(path);
    continue;
  }
  const v = judge(cov);
  if (v) violations.push(v);
}

const scopeLabel = mode === "all" ? "仓库全量" : `改动文件（基线 ${base}）`;
console.log(
  `\n单文件覆盖率门禁（${scopeLabel}）：函数 ${FUNC_THRESHOLD_PCT}% / 行 > ${LINE_THRESHOLD_PCT}%`,
);
console.log(`受检文件：${targets.length}（lcov 收录 ${coverage.size}）`);

if (violations.length > 0) {
  console.log(`\n违规 ${violations.length} 个：`);
  for (const v of violations) {
    const line = v.linePct === null ? "n/a" : `${v.linePct.toFixed(2)}%`;
    const func = v.funcPct === null ? "n/a" : `${v.funcPct.toFixed(2)}%`;
    console.log(`  ❌ [行 ${line} / 函数 ${func}] ${v.path} — ${v.reason}`);
  }
}
if (missing.length > 0) {
  console.log(`\n未被覆盖率收录 ${missing.length} 个（视为违规：未被任何测试加载）：`);
  for (const p of missing) console.log(`  ❌ ${p}`);
}

if (violations.length === 0 && missing.length === 0) {
  console.log("\n✅ 单文件覆盖率门禁通过");
  process.exit(0);
}

console.error(
  `\n❌ 单文件覆盖率门禁失败：${violations.length + missing.length} 项（聚合阈值通过不代表单文件达标）`,
);
process.exit(1);
