/**
 * 外部项目 API 文档源校验（`bun run api-docs:validate`）
 *
 * 扫描 `api-docs/sources/*.json`，逐个执行 `docs/API文档聚合接入规范.md` §4 的
 * 机器可判定验收项；存在 error 即非零退出，PR 门禁据此拦截。
 *
 * @remarks
 * 只校验**已提交到本仓库**的 spec，不联网、不读构建产物——所以它在 CI 的
 * `typecheck` 之前即可运行，几十毫秒级。
 *
 * 跨文件重复（title / operationId）只打印提示，不影响退出码。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

import { validateApiDocSources, type ApiDocSourceInput } from "./lib/api-docs-sources";

/** 仓库根（CI 与本地均为当前工作目录） */
const REPO_ROOT = process.cwd();

/** 接入方提交 spec 的目录 */
const SOURCES_DIR = join(REPO_ROOT, "api-docs", "sources");

/** 人类可读体积 */
function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

/** 主流程：读目录 → 校验 → 打印报告（有 error 则非零退出） */
function main(): void {
  if (!existsSync(SOURCES_DIR)) {
    process.stderr.write(`❌ 未找到 ${relative(REPO_ROOT, SOURCES_DIR)}，请先创建该目录\n`);
    process.exitCode = 1;
    return;
  }

  const inputs: ApiDocSourceInput[] = readdirSync(SOURCES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const raw = readFileSync(join(SOURCES_DIR, entry.name), "utf8");
      return { name: entry.name, raw, bytes: Buffer.byteLength(raw, "utf8") };
    });

  if (inputs.length === 0) {
    process.stdout.write("ℹ️ api-docs/sources 暂无外部文档域（目录存在即通过）\n");
    return;
  }

  const { reports, errors: globalErrors, warnings: globalWarnings } = validateApiDocSources(inputs);
  const errorCount = reports.reduce((sum, report) => sum + report.errors.length, 0);
  const warningCount = reports.reduce((sum, report) => sum + report.warnings.length, 0);
  process.stdout.write(`api-docs/sources：${reports.length} 个文档域\n\n`);

  for (const report of reports) {
    const head = report.errors.length === 0 ? "✅" : "❌";
    const label = report.title === null ? report.name : `${report.name}「${report.title}」`;
    process.stdout.write(`${head} ${label}（${formatSize(report.bytes)}）\n`);
    for (const error of report.errors) process.stdout.write(`   ❌ ${error}\n`);
    for (const warning of report.warnings) process.stdout.write(`   ⚠️ ${warning}\n`);
  }

  for (const error of globalErrors) process.stderr.write(`❌ ${error}\n`);
  for (const warning of globalWarnings) process.stdout.write(`⚠️ ${warning}\n`);

  if (errorCount + globalErrors.length > 0) {
    process.stderr.write(
      `\n合计 ${errorCount + globalErrors.length} 个必改项、${warningCount + globalWarnings.length} 个提示项；` +
        `规范见 docs/API文档聚合接入规范.md\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `\n✅ 全部通过（${reports.length} 个文档域，${warningCount + globalWarnings.length} 个提示项）\n`,
  );
}

if (import.meta.main) main();
