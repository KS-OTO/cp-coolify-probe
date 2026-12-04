/**
 * scripts/run-changed-tests.ts
 *
 * 增量测试执行器
 *
 * 功能：
 * 1. 通过 `git diff` 获取变更的文件清单
 * 2. 过滤出 `*.ts` / `*.tsx` 文件
 * 3. 为每个变更文件找到对应的 `*.test.ts` 测试文件
 * 4. 仅运行这些测试文件（大幅提升本地开发反馈速度）
 *
 * 默认基线为 `HEAD~1`，可通过环境变量 `GIT_BASE_BRANCH` 指定其他基线
 * （如 `GIT_BASE_BRANCH=origin/main`）。
 *
 * 配套命令：`bun run test:changed`
 */

import { resolve, sep } from "node:path";

/**
 * 仓库根目录（脚本执行时所在目录的上一层）。
 */
const REPO_ROOT = resolve(import.meta.dir, "..");

/**
 * 默认 Git 差异基线。
 */
const DEFAULT_BASE = "HEAD~1";

/**
 * 支持的源码文件后缀。
 */
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx"]);

/**
 * 排除的目录（不扫描测试覆盖的目录）。
 */
const EXCLUDED_DIRS = new Set(["node_modules", ".next", "dist", "coverage", ".turbo", "out"]);

/**
 * 执行子进程并返回 stdout。
 *
 * @param cmd - 可执行命令
 * @param args - 命令行参数
 * @returns 标准输出内容
 * @throws 当命令退出码非 0 时抛出错误（含 stderr 内容）
 */
async function exec(cmd: string, args: string[]): Promise<string> {
  const proc = Bun.spawn([cmd, ...args], {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`Command failed (${cmd} ${args.join(" ")}): ${stderr || stdout}`);
  }
  return stdout;
}

/**
 * 读取 Git 差异中的变更文件列表。
 *
 * @param base - Git 差异基线（commit / branch / tag）
 * @returns 变更文件路径数组（相对仓库根）
 */
async function getChangedFiles(base: string): Promise<string[]> {
  // 同时获取 staged + unstaged + untracked（已跟踪文件）
  // 使用 `git diff --name-only --diff-filter=ACMRT` 排除删除的（D）文件
  const output = await exec("git", ["diff", "--name-only", "--diff-filter=ACMRT", base]);
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * 扫描 untracked 文件（git diff 不包含未跟踪文件）。
 *
 * @returns untracked 文件路径数组
 */
async function getUntrackedFiles(): Promise<string[]> {
  // `git ls-files --others --exclude-standard` 列出未跟踪文件且排除 .gitignore 中的
  try {
    const output = await exec("git", ["ls-files", "--others", "--exclude-standard"]);
    return output
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    return [];
  }
}

/**
 * 判断文件后缀是否为源码文件。
 *
 * @param filePath - 文件路径
 * @returns 是否为源码文件
 */
function isSourceFile(filePath: string): boolean {
  const lastDot = filePath.lastIndexOf(".");
  if (lastDot < 0) return false;
  return SOURCE_EXTENSIONS.has(filePath.slice(lastDot));
}

/**
 * 判断路径是否在排除目录内。
 *
 * @param filePath - 相对仓库根的路径
 * @returns 是否应排除
 */
function isExcluded(filePath: string): boolean {
  const segments = filePath.split("/");
  return segments.some((seg) => EXCLUDED_DIRS.has(seg));
}

/**
 * 将源码文件路径转换为对应的测试文件路径。
 *
 * 策略：
 * - `src/foo/bar.ts` → `src/foo/bar.test.ts`
 * - `src/foo/bar.tsx` → `src/foo/bar.test.tsx`
 * - 若 `bar.test.ts` 不存在，则在同目录搜索其他命名约定的测试文件
 *
 * @param sourceFile - 源码相对路径
 * @returns 测试文件相对路径
 */
function deriveTestPath(sourceFile: string): string {
  // 已经是测试文件：直接返回
  if (sourceFile.includes(".test.")) return sourceFile;
  const lastDot = sourceFile.lastIndexOf(".");
  if (lastDot < 0) return sourceFile;
  const base = sourceFile.slice(0, lastDot);
  const ext = sourceFile.slice(lastDot);
  return `${base}.test${ext}`;
}

/**
 * 检查文件是否存在。
 *
 * @param relativePath - 相对仓库根的路径
 * @returns 文件是否存在
 */
async function fileExists(relativePath: string): Promise<boolean> {
  // 路径守卫：git diff/ls-files 输出直接进入 join 的纵深防御——越界即判不存在
  const absolute = resolve(REPO_ROOT, relativePath);
  if (absolute !== REPO_ROOT && !absolute.startsWith(REPO_ROOT + sep)) return false;
  try {
    const file = Bun.file(absolute);
    return await file.exists();
  } catch {
    return false;
  }
}

/**
 * 收集每个变更源码文件对应的测试文件。
 *
 * @param sourceFiles - 变更的源码文件相对路径数组
 * @returns 存在并将被运行的测试文件路径数组
 */
async function collectTestFiles(sourceFiles: string[]): Promise<string[]> {
  const tests = new Set<string>();
  for (const source of sourceFiles) {
    // 已是测试文件直接运行
    if (source.includes(".test.")) {
      if (await fileExists(source)) tests.add(source);
      continue;
    }
    const testPath = deriveTestPath(source);
    if (await fileExists(testPath)) {
      tests.add(testPath);
    }
  }
  return Array.from(tests).toSorted();
}

/**
 * 主流程：获取变更 → 过滤 → 收集测试 → 运行。
 */
async function main(): Promise<void> {
  const base = process.env.GIT_BASE_BRANCH ?? DEFAULT_BASE;
  console.log(`🔍 Git diff base: ${base}`);

  // 1. 收集变更文件
  const [changedFiles, untrackedFiles] = await Promise.all([
    getChangedFiles(base).catch((err: unknown) => {
      // 拿不到 diff 就等于「无法判定变更范围」：此时放行等于门禁失效
      // （Wave 3 裁定 P0-4c：CI 浅克隆下 HEAD~1 不存在，曾静默零测试通过）。
      console.error(`❌ 无法对比 ${base}：${err instanceof Error ? err.message : String(err)}`);
      console.error("   请先 fetch 基线（如 GIT_BASE_BRANCH=origin/main）或改用全量测试。");
      process.exit(1);
    }),
    getUntrackedFiles(),
  ]);

  const allFiles = Array.from(new Set([...changedFiles, ...untrackedFiles]));
  console.log(`📝 变更文件总数：${allFiles.length}（含 untracked）`);

  // 2. 过滤：源码文件 + 排除目录
  const sourceFiles = allFiles.filter((f) => isSourceFile(f)).filter((f) => !isExcluded(f));

  if (sourceFiles.length === 0) {
    console.log("✅ 没有源码变更，无需运行测试");
    process.exit(0);
  }

  console.log(`📦 源码变更：${sourceFiles.length} 个文件`);
  for (const f of sourceFiles) console.log(`   - ${f}`);

  // 3. 收集测试文件
  const testFiles = await collectTestFiles(sourceFiles);
  if (testFiles.length === 0) {
    console.log("⚠️  未找到任何对应的 .test.ts 文件，跳过测试");
    process.exit(0);
  }

  console.log(`\n🧪 收集到 ${testFiles.length} 个测试文件：`);
  for (const f of testFiles) console.log(`   - ${f}`);

  // 4. 运行测试（每文件独立进程）
  // bun test --isolate <多文件> 仍共享同一进程的 mock.module 注册表——
  // A 文件的模块 mock 会泄漏进 B 文件（实证：@tanstack/react-query /
  // @better-auth-ui/react mock 令后续文件 SyntaxError，2026-09-23）。
  // 每文件一个 bun test 进程才是真隔离（项目已知坑：组件测试 mock 泄漏族）。
  console.log("\n▶️  开始运行增量测试（每文件独立进程，防 mock 泄漏）...\n");
  const failed: string[] = [];
  for (const f of testFiles) {
    const proc = Bun.spawn(["bun", "test", "--isolate", f], {
      cwd: REPO_ROOT,
      stdout: "inherit",
      stderr: "inherit",
    });
    const code = await proc.exited;
    if (code !== 0) {
      failed.push(f);
      console.error(`❌ ${f}（exit ${code}）`);
    }
  }

  if (failed.length > 0) {
    console.error(`\n💥 ${failed.length}/${testFiles.length} 个测试文件失败：`);
    for (const f of failed) console.error(`   - ${f}`);
    process.exit(1);
  }
  console.log(`\n✅ 全部 ${testFiles.length} 个测试文件通过`);
  process.exit(0);
}

await main();
