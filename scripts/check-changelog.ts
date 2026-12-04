/**
 * CHANGELOG 门禁：代码变更必须伴随 CHANGELOG.md 更新。
 *
 * 两处复用（同一套豁免规则，防止本地与 CI 口径漂移）：
 * - husky pre-commit：`bun scripts/check-changelog.ts --staged`（检查暂存区）
 * - CI PR job：`bun scripts/check-changelog.ts --base origin/main`（检查 PR 全量 diff）
 *
 * 豁免：纯文档 / CI 配置 / 仓库杂项变更不要求更新日志——
 * 只有存在实际代码/配置/依赖变更时才强制，避免纯文档提交被误拦。
 *
 * @example 检查暂存区
 * bun scripts/check-changelog.ts --staged
 * @example 检查与基线分支的差异
 * bun scripts/check-changelog.ts --base origin/main
 */

/** 豁免路径模式：命中任一则该文件不视为「代码变更」 */
const EXEMPT_PATTERNS: RegExp[] = [
  /^docs\//, // 文档目录
  /^tasks\//, // 任务计划与进度台账（纯文档，无运行时代码）
  /^\.agents\//, // agent skills 说明文档（SKILL.md 等，纯文档性质）
  /^\.github\//, // CI workflow 与仓库配置
  /^\.husky\//, // git hooks 配置
  /^CHANGELOG\.md$/, // 更新日志本身
  /^[^/]+\.md$/, // 根目录 Markdown（AGENTS/CLAUDE/README）
  /^LICENSE/, // 许可证
  /^\.gitignore$/,
  /^\.gitleaksignore$/,
  /^\.nvmrc$/,
  /^\.editorconfig$/,
];

/** 判定文件是否属于豁免路径 */
export function isExempt(file: string): boolean {
  return EXEMPT_PATTERNS.some((p) => p.test(file));
}

/**
 * 规范化 git 输出的路径行。
 *
 * 中文路径在 core.quotepath 默认行为下输出为带引号 + 八进制转义的 C 风格
 * 字符串（如 `"docs/\345\220\216..."`），直接匹配会令 docs/ 豁免失效、纯文档
 * PR 被误拦（PR #14 实测）。本函数：剥引号 → 将 \ddd 八进制字节序列与
 * \\ \" 等转义还原为 UTF-8 原文。无转义时原样通过（幂等无损）。
 */
export function normalizeGitPath(line: string): string {
  let path = line.trim();
  const quoted = path.startsWith('"') && path.endsWith('"') && path.length >= 2;
  if (quoted) {
    path = path.slice(1, -1);
  }
  // 快路径：无引号且无转义序列时原样通过（幂等无损，避免无谓的字节往返）
  if (!quoted && !path.includes("\\")) {
    return path;
  }
  const bytes: number[] = [];
  let ascii = "";
  const flushAscii = () => {
    if (ascii) {
      bytes.push(...Buffer.from(ascii, "utf8"));
      ascii = "";
    }
  };
  for (let i = 0; i < path.length; i++) {
    const ch = path[i];
    if (ch === "\\" && /[0-7]/.test(path[i + 1] ?? "")) {
      flushAscii();
      const oct = /^[0-7]{1,3}/.exec(path.slice(i + 1, i + 4))?.[0] ?? "";
      bytes.push(parseInt(oct, 8));
      i += oct.length;
    } else if (ch === "\\" && i + 1 < path.length) {
      flushAscii();
      ascii += path[i + 1];
      i += 1;
    } else {
      ascii += ch;
    }
  }
  flushAscii();
  return Buffer.from(bytes).toString("utf8");
}

/** 从 git diff 取变更文件清单（禁用 quotepath 转义 + 规范化兜底） */
export async function listChangedFiles(
  mode: "--staged" | "--base",
  base?: string,
): Promise<string[]> {
  const args =
    mode === "--staged"
      ? ["diff", "--cached", "--name-only"]
      : ["diff", "--name-only", `${base}...HEAD`];
  // core.quotepath=false：中文等非 ASCII 路径输出原文而非带引号八进制转义（否则豁免匹配失效）
  const proc = Bun.spawnSync(["git", "-c", "core.quotepath=false", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    console.error(`❌ git diff 执行失败：${proc.stderr.toString().slice(0, 200)}`);
    process.exit(2);
  }
  // 规范化：剥引号 + 八进制转义还原（normalizeGitPath 幂等无损，主分支实现为超集）
  return proc.stdout.toString().split("\n").map(normalizeGitPath).filter(Boolean);
}

export async function main(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== "--staged" && mode !== "--base") {
    console.error("用法：bun scripts/check-changelog.ts --staged | --base <ref>");
    process.exit(2);
  }
  const base = mode === "--base" ? process.argv[3] : undefined;
  if (mode === "--base" && !base) {
    console.error("❌ --base 模式需要提供基线引用（如 origin/main）");
    process.exit(2);
  }

  const changed = await listChangedFiles(mode, base);
  const codeChanges = changed.filter((f) => !isExempt(f));
  const hasChangelog = changed.includes("CHANGELOG.md");

  if (codeChanges.length > 0 && !hasChangelog) {
    console.error("❌ CHANGELOG 门禁：检测到代码/依赖/配置变更，但未更新 CHANGELOG.md");
    console.error("");
    console.error("   涉及文件：");
    for (const f of codeChanges.slice(0, 10)) console.error(`   - ${f}`);
    if (codeChanges.length > 10) console.error(`   … 等共 ${codeChanges.length} 个文件`);
    console.error("");
    console.error("   请在 CHANGELOG.md 的 [Unreleased] 下补充对应条目后重新提交。");
    console.error("   （纯文档 / .github / .husky / Markdown 变更无需更新日志）");
    process.exit(1);
  }

  console.log(
    codeChanges.length === 0
      ? "✅ CHANGELOG 门禁：全部变更均为豁免路径（文档/CI/杂项），无需更新日志"
      : "✅ CHANGELOG 门禁：CHANGELOG.md 已随代码变更更新",
  );
}

// 仅直接执行时运行门禁；被测试导入时只暴露函数（测试性 seam）
if (import.meta.main) {
  await main();
}
