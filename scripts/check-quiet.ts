/**
 * scripts/check-quiet.ts
 *
 * 静默模式质量检查器
 *
 * 功能：执行 `bun run check` 全量检查流程，但**抑制具体错误输出**，
 * 仅显示每个工序的成功/失败状态与汇总结果。
 *
 * 使用场景：
 * - 终端演示/截图（避免大量错误输出污染）
 * - 状态总览仪表盘
 * - 配合 `pre-commit` 时减少噪音
 *
 * 配套命令：`bun run check:quiet`
 */

import { resolve } from "node:path";

/**
 * 仓库根目录。
 */
const REPO_ROOT = resolve(import.meta.dir, "..");

/**
 * 检查工序（与 `package.json` 中 `check` 脚本一致）。
 */
const STEPS: ReadonlyArray<{ name: string; cmd: string; args: string[] }> = [
  { name: "Oxfmt format check", cmd: "bun", args: ["run", "format:check"] },
  { name: "Oxlint lint", cmd: "bun", args: ["run", "lint"] },
  { name: "TypeScript typecheck", cmd: "bun", args: ["run", "typecheck"] },
  { name: "Test presence check", cmd: "bun", args: ["run", "check:tests"] },
  { name: "jscpd duplicate check", cmd: "bun", args: ["run", "jscpd"] },
  { name: "i18n dictionary validate", cmd: "bun", args: ["run", "i18n:validate"] },
  { name: "oRPC contract check", cmd: "bun", args: ["run", "orpc:check"] },
  { name: "OpenAPI spec generate", cmd: "bun", args: ["run", "openapi:generate"] },
  { name: "OpenAPI lint", cmd: "bun", args: ["run", "openapi:lint"] },
];

/**
 * 单个工序的执行结果。
 */
interface StepResult {
  name: string;
  status: "passed" | "failed" | "skipped";
  durationMs: number;
}

/**
 * 执行单个工序并捕获结果。
 *
 * @param step - 工序定义
 * @returns 工序执行结果
 */
async function runStep(step: { name: string; cmd: string; args: string[] }): Promise<StepResult> {
  const start = performance.now();
  try {
    const proc = Bun.spawn([step.cmd, ...step.args], {
      cwd: REPO_ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    const exitCode = await proc.exited;
    const durationMs = performance.now() - start;
    if (exitCode === 0) {
      return { name: step.name, status: "passed", durationMs };
    }
    return { name: step.name, status: "failed", durationMs };
  } catch {
    return {
      name: step.name,
      status: "skipped",
      durationMs: performance.now() - start,
    };
  }
}

/**
 * 格式化单个工序的状态输出。
 *
 * @param result - 工序结果
 * @returns 格式化字符串
 */
function formatStep(result: StepResult): string {
  const icon = result.status === "passed" ? "✅" : result.status === "failed" ? "❌" : "⏭️ ";
  const dur = `${(result.durationMs / 1000).toFixed(1)}s`;
  return `${icon}  ${result.name.padEnd(32, " ")}  ${dur}`;
}

/**
 * 主流程：顺序执行所有工序 → 汇总结果 → 退出码。
 */
async function main(): Promise<void> {
  const overallStart = performance.now();
  console.log("🔍 开始静默模式质量检查...\n");

  const results: StepResult[] = [];
  for (const step of STEPS) {
    process.stdout.write(`⏳ ${step.name} ...\r`);
    const result = await runStep(step);
    results.push(result);
    // 用 ANSI 转义擦除进度提示
    process.stdout.write("\x1b[2K\r");
  }

  // 输出汇总
  console.log("─".repeat(60));
  for (const r of results) console.log(formatStep(r));
  console.log("─".repeat(60));

  const passed = results.filter((r) => r.status === "passed").length;
  const failed = results.filter((r) => r.status === "failed").length;
  const skipped = results.filter((r) => r.status === "skipped").length;
  const totalDuration = ((performance.now() - overallStart) / 1000).toFixed(1);

  console.log(`\n汇总：${passed} 通过 / ${failed} 失败 / ${skipped} 跳过，耗时 ${totalDuration}s`);

  if (failed > 0) {
    console.log("\n💡 提示：失败工序的具体错误请运行 `bun run check` 查看");
    process.exit(1);
  }
  console.log("\n🎉 全部工序通过");
  process.exit(0);
}

await main();
