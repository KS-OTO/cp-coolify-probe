/**
 * 测试存在性检查器
 *
 * 功能：
 * 1. 扫描 src 目录下所有 .ts 文件（排除 .test.ts、.d.ts、类型声明文件）
 * 2. 验证每个源码文件都存在对应的 .test.ts 测试文件
 * 3. 缺失测试时输出文件清单并以退出码 1 报错
 *
 * 配套命令：bun run check:tests
 */

import { join, relative, resolve, sep } from "node:path";

/**
 * 仓库根目录。
 */
const REPO_ROOT = resolve(import.meta.dir, "..");

/**
 * 扫描根目录。
 */
const SOURCE_ROOT = join(REPO_ROOT, "src");

/**
 * 排除的目录（不影响生产逻辑、不强制测试）。
 */
const EXCLUDED_DIRS = new Set([
  "node_modules",
  ".next",
  "dist",
  "coverage",
  ".turbo",
  "out",
  "docs/参考代码",
  "__tests__", // 兼容 jest 风格，但本项目统一 *.test.ts
]);

/**
 * 排除的文件名后缀（无需配套测试）。
 *
 * `.generated.ts` 是构建产物（由 `scripts/contract/generate-error-catalog.ts` 等
 * 从真源生成，`--check` 门禁保证与真源一致），测试应打生成器的输入而非产物，
 * 否则每改一行生成物都要手写同义反复断言。
 */
const EXCLUDED_SUFFIXES = [".d.ts", ".test.ts", ".test.tsx", ".generated.ts"];

/**
 * 排除的文件名（含特定业务后缀）。
 */
const EXCLUDED_PATTERNS = [".d.ts"];

/**
 * 测试基建豁免清单（W8 · A-87「513 强制同名 .test.ts 误伤」修正）：
 * 以 `.test-utils.ts` 结尾或显式登记的模块**本身就是测试通道**——
 * 强制其同名 .test.ts 会催生「为测试而测试」的空断言文件（覆盖错觉源头，
 * 04-qa §0 矩阵结论）。行为由 tests/e2e 真实链路守护。
 */
const TEST_INFRA_EXEMPT = new Set<string>([
  "src/lib/auth/test-utils.ts", // E2E 建号/组织制备基础设施（A-55 API 通道）
]);

/** 判定路径是否为测试基建模块（豁免同名测试，但**不豁免** lint/类型）。 */
function isTestInfraFile(filePath: string): boolean {
  return TEST_INFRA_EXEMPT.has(filePath) || filePath.endsWith("/test-utils.ts");
}

/**
 * 递归收集目录中的所有文件路径。
 *
 * @param dir - 起始目录绝对路径
 * @param base - 起始目录基准（用于计算相对路径）
 * @returns 相对仓库根的文件路径数组
 */
async function walkDir(dir: string, _base: string): Promise<string[]> {
  const results: string[] = [];
  const glob = new Bun.Glob("**/*");
  for await (const relativePath of glob.scan({ cwd: dir, followSymlinks: false })) {
    const absolute = join(dir, relativePath);
    const file = Bun.file(absolute);
    // 仅保留文件（排除目录）
    if (!(await file.exists())) continue;
    // 计算相对仓库根路径
    const relToRoot = relative(REPO_ROOT, absolute).split(sep).join("/");
    // 排除特定目录
    const segments = relToRoot.split("/");
    if (segments.some((seg) => EXCLUDED_DIRS.has(seg))) continue;
    // 排除特定文件模式
    if (EXCLUDED_PATTERNS.some((p) => relToRoot.endsWith(p))) continue;
    results.push(relToRoot);
  }
  return results;
}

/**
 * 判断文件是否为需要测试覆盖的源码文件。
 *
 * @param filePath - 相对路径
 * @returns 是否需要测试覆盖
 */
function isSourceFile(filePath: string): boolean {
  if (!filePath.endsWith(".ts") && !filePath.endsWith(".tsx")) return false;
  if (EXCLUDED_SUFFIXES.some((s) => filePath.endsWith(s))) return false;
  // 类型声明文件
  if (filePath.endsWith(".d.ts")) return false;
  return true;
}

/**
 * 检查文件是否存在。
 *
 * @param relativePath - 相对仓库根的路径
 * @returns 文件是否存在
 */
async function fileExists(relativePath: string): Promise<boolean> {
  try {
    const file = Bun.file(join(REPO_ROOT, relativePath));
    return await file.exists();
  } catch {
    return false;
  }
}

/**
 * 查找同模块下的测试文件。
 *
 * 策略：同目录下 `*.test.ts` 或 `*.test.tsx`
 *
 * @param sourceFile - 源码文件相对路径
 * @returns 测试文件相对路径（若存在）
 */
async function findTestFile(sourceFile: string): Promise<string | null> {
  const lastDot = sourceFile.lastIndexOf(".");
  if (lastDot < 0) return null;
  const baseName = sourceFile.slice(0, lastDot);
  // 优先 .test.ts，再 .test.tsx
  const candidates = [`${baseName}.test.ts`, `${baseName}.test.tsx`];
  for (const candidate of candidates) {
    if (await fileExists(candidate)) return candidate;
  }
  return null;
}

/**
 * E2E 负向锁扫描（W8 · A-55 / A-87）——对 tests/{e2e,browser-e2e}/*.spec.ts：
 * 1. 禁止 SQL 直插建号（`insertE2EUser(` / `insert into users`）作为制备通道；
 *    唯一例外为 LEGACY 清单（历史用例，Phase 3 收敛）——tests/e2e 已全量走
 *    API 通道（helpers.provisionUser → sign-up+verify），新文件零豁免。
 * 2. 禁止假绿形态：`expect(true).toBe(true)`、恒真 `toBeGreaterThanOrEqual(0)`、
 *    `return console.log(...)` 式跳过分枝（04-qa §4.5 清单锁死，防复发）。
 * 注释行（`*` / `//` 开头）不计——文档中的反例引用合法。
 */
const E2E_LEGACY_DIRECT_INSERT = new Set<string>([
  "tests/browser-e2e/auth-boundary.spec.ts",
  "tests/browser-e2e/auth-real-flows.spec.ts",
  "tests/browser-e2e/smoke-flows.spec.ts",
]);

const E2E_FAKE_GREEN_PATTERNS: readonly RegExp[] = [
  /expect\(true\)\s*\.toBe\(true\)/,
  /toBeGreaterThanOrEqual\(0\)/,
  /return\s+console\.log\(/,
];

/**
 * 执行 E2E 负向锁扫描。
 *
 * @returns 违规描述列表（空=通过）
 */
async function checkE2ELocks(): Promise<string[]> {
  const violations: string[] = [];
  const glob = new Bun.Glob("tests/{e2e,browser-e2e}/**/*.spec.ts");
  for await (const rel of glob.scan({ cwd: REPO_ROOT, followSymlinks: false })) {
    const normalized = rel.split(sep).join("/");
    const text = await Bun.file(join(REPO_ROOT, normalized)).text();
    const lines = text.split(/\r?\n/);
    const directInsertAllowed = E2E_LEGACY_DIRECT_INSERT.has(normalized);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? "";
      const trimmed = line.trim();
      if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) continue;
      if (!directInsertAllowed && /insertE2EUser\(|insert into users/i.test(line)) {
        violations.push(
          `${normalized}:${i + 1} 使用 SQL 直插建号通道（A-55：应走 src/lib/auth/test-utils.ts API helper）`,
        );
      }
      for (const pattern of E2E_FAKE_GREEN_PATTERNS) {
        if (pattern.test(line)) {
          violations.push(`${normalized}:${i + 1} 假绿形态 ${pattern.source}（04-qa §4.5 负向锁）`);
        }
      }
    }
  }
  return violations;
}

/**
 * 主流程：扫描 → 校验 → 报告。
 */
async function main(): Promise<void> {
  console.log("🔍 扫描 src/ 目录下的源码文件...\n");

  const allFiles = await walkDir(SOURCE_ROOT, SOURCE_ROOT);
  const sourceFiles = allFiles.filter((f) => isSourceFile(f) && !isTestInfraFile(f)).toSorted();

  console.log(`📦 源码文件总数：${sourceFiles.length}`);
  if (sourceFiles.length === 0) {
    console.log("✅ 无源码文件，跳过检查");
    process.exit(0);
  }

  // 并发检查每个文件的测试存在性
  const checks = await Promise.all(
    sourceFiles.map(async (file) => {
      const testFile = await findTestFile(file);
      return { source: file, test: testFile };
    }),
  );

  const missing = checks.filter((c) => c.test === null);
  const covered = checks.filter((c) => c.test !== null);

  // 输出报告
  console.log(`\n✅ 已覆盖：${covered.length}/${sourceFiles.length} 个文件`);
  for (const { source, test } of covered) {
    console.log(`   ✓ ${source}  →  ${test}`);
  }

  if (missing.length > 0) {
    console.log(`\n❌ 缺失测试：${missing.length} 个文件`);
    for (const { source } of missing) {
      console.log(`   ✗ ${source}`);
    }
  } else {
    console.log("\n🎉 所有源码文件均已配套测试文件（test-utils 基建清单除外）");
  }

  // E2E 负向锁（A-55/A-87）——独立于同名规则，两类违规合并决定退出码
  const e2eViolations = await checkE2ELocks();
  if (e2eViolations.length > 0) {
    console.log(`\n❌ E2E 负向锁违规：${e2eViolations.length} 项`);
    for (const v of e2eViolations) console.log(`   ✗ ${v}`);
  } else {
    console.log("✅ E2E 负向锁：无 SQL 直插建号（LEGACY 清单外）、无假绿形态");
  }

  if (missing.length > 0 || e2eViolations.length > 0) {
    console.log("\n💡 提示：为上述每个文件创建同名的 `*.test.ts` 文件；E2E 违规按注释指引改通道");
    process.exit(1);
  }
  process.exit(0);
}

await main();
