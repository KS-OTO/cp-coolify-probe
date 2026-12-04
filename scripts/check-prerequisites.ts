/**
 * CI 前置条件检查（fail-fast）
 *
 * 在 CI 第一行就跑，确保：
 * 1. 必需工作流文件存在（避免误删导致 CI 静默漏门）
 * 2. 必需 .github 配置文件存在
 * 3. .env.local 不被 git 跟踪
 * 4. bun.lock 存在（CI 用 --frozen-lockfile 必须）
 * 5. package.json packageManager / engines.bun 锁定
 *
 * 用法：bun run scripts/check-prerequisites.ts
 * 退出码：0 通过；非 0 失败
 *
 * v1.8（2026-11-30）：CI 配额精简——react-doctor / pr-quality 两个恒绿 workflow 删除，
 * E2E 拆分为 e2e.yml（低频触发）
 * v1.5（2026-09）：精简到 5 个可工作的 workflow + 6 个配置文件
 * v1.4 及更早的 ai-review / a11y / auto-approve / auto-merge /
 * codeowners-validation / codeql 已废弃——详见 docs/CI部署手札 §8.6
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { asRecord } from "@/lib/json";
import { displayText } from "@/lib/text";

const REPO_ROOT = resolve(import.meta.dir, "..");
const ERRORS: string[] = [];
const WARNINGS: string[] = [];

function fail(msg: string): void {
  ERRORS.push(msg);
  console.error(`❌ ${msg}`);
}
function warn(msg: string): void {
  WARNINGS.push(msg);
  console.warn(`⚠️  ${msg}`);
}
function pass(msg: string): void {
  console.log(`✅ ${msg}`);
}

// === 1. 必需工作流文件（v2.0，2026-11-30 二次精简：只留 PR → main 与发版） ===
// 已废弃（详见 docs/CI部署手札 §8.6 / §16）：
//   - ai-review.yml：v1.4 报 "workflow file issue" 假失败
//   - a11y.yml：playwright 浏览器装包 + DB 迁移链路未端到端验证
//   - auto-approve / auto-merge：未实际触发（无 Dependabot PR 验证）
//   - codeowners-validation：owner_checker 依赖真实 GitHub 团队，本项目
//     是单人开发期、@main-owner 是占位，校验恒为警告
//   - codeql.yml：v1.3 改成不阻塞即等于无门禁（findings 仅走 SARIF review）
//   - react-doctor.yml（2026-11-30）：advisory 恒绿；本地 `bun run check` 已含
//     `react-doctor --scope changed`，恢复见手札 §12
//   - pr-quality.yml（2026-11-30）：私有仓 author-association 全豁免恒绿；
//     开源前按手札 §11 恢复
//   - e2e.yml / security.yml / semgrep.yml / stale.yml / labeler.yml /
//     pr-title.yml（2026-11-30 二次精简）：用户决策「仅保留 PR → main」，
//     全部删除；能力去向见手札 §16
// 重新启用方法：见 docs/CI部署手札 §8.6 / §16
const requiredWorkflows = ["ci.yml", "release.yml"];
for (const f of requiredWorkflows) {
  const p = join(REPO_ROOT, ".github", "workflows", f);
  if (existsSync(p)) {
    pass(`workflow: .github/workflows/${f}`);
  } else {
    fail(`缺失工作流文件 .github/workflows/${f}（可能被误删）`);
  }
}

// === 2. 必需 .github 配置文件（v2.0：labeler.yml 随 labeler workflow 一并删除） ===
// 已废弃：.github/REVIEW.md（仅 ai-review.yml 用；删除后该文件无引用）
// 当前单人开发期：CODEOWNERS 保留作为评审参考，但不强制 owner 存在
const requiredConfigs: Array<[string, string]> = [
  [".github/dependabot.yml", "Dependabot 配置"],
  [".github/CODEOWNERS", "CODEOWNERS 文件（仅参考；非强制）"],
  [".github/PULL_REQUEST_TEMPLATE.md", "PR 模板"],
  ["commitlint.config.cjs", "commitlint 配置"],
  [".husky/commit-msg", "commit-msg hook"],
];
for (const [rel, desc] of requiredConfigs) {
  const p = join(REPO_ROOT, rel);
  if (existsSync(p)) {
    pass(`${desc}: ${rel}`);
  } else {
    fail(`缺失 ${desc}: ${rel}`);
  }
}

// === 3. .env.local 不被 git 跟踪 ===
const envLocal = join(REPO_ROOT, ".env.local");
if (existsSync(envLocal)) {
  try {
    const result = execFileSync("git", ["check-ignore", ".env.local"], {
      cwd: REPO_ROOT,
      encoding: "utf-8",
      shell: false,
    });
    const ignored = result.trim();
    if (ignored) {
      pass(`.env.local 存在本地且被 .gitignore 排除（${ignored}）`);
    } else {
      fail(".env.local 在仓库根目录但未被 .gitignore 排除！");
    }
  } catch (e) {
    const err = asRecord(e);
    fail(
      `.env.local 在仓库根目录但未被 .gitignore 排除（git check-ignore exit=${typeof err.status === "number" ? err.status : "?"}）`,
    );
  }
} else {
  pass(".env.local 不在仓库（CI Secrets 唯一来源）");
}
const envExample = join(REPO_ROOT, ".env.example");
if (!existsSync(envExample)) {
  warn(".env.example 缺失——新成员无参考可依（建议补全）");
}

// === 4. bun.lock 存在 ===
const lockfile = join(REPO_ROOT, "bun.lock");
if (existsSync(lockfile)) {
  const stat = statSync(lockfile);
  pass(`bun.lock 存在 (${(stat.size / 1024).toFixed(1)} KB)`);
} else {
  fail("bun.lock 缺失——CI 必须用 --frozen-lockfile，无法保证可复现构建");
}

// === 5. package.json packageManager / engines.bun 锁定 ===
const pkgPath = join(REPO_ROOT, "package.json");
if (existsSync(pkgPath)) {
  try {
    const pkg = asRecord<{
      packageManager?: string;
      engines?: { bun?: string; node?: string };
    }>(JSON.parse(readFileSync(pkgPath, "utf-8")));
    if (pkg.packageManager) {
      pass(`packageManager 锁定: ${pkg.packageManager}`);
    } else {
      fail("package.json 缺少 packageManager 字段（corepack / CI 无法固定版本）");
    }
    if (pkg.engines?.bun) {
      pass(`engines.bun: ${pkg.engines.bun}`);
    } else {
      warn("package.json 缺少 engines.bun 字段（建议加最小版本约束）");
    }
  } catch (e) {
    fail(`package.json 解析失败: ${e instanceof Error ? e.message : displayText(e)}`);
  }
} else {
  fail("package.json 缺失");
}

// === 总结 ===
console.log("");
console.log("=".repeat(60));
if (ERRORS.length === 0) {
  console.log(`✅ 前置条件全部通过（${WARNINGS.length} 个非阻塞警告）`);
  process.exit(0);
} else {
  console.log(`❌ 前置条件检查失败（${ERRORS.length} 个错误，${WARNINGS.length} 个警告）`);
  console.log("");
  console.log("修复建议：");
  for (const e of ERRORS) {
    console.log(`  - ${e}`);
  }
  process.exit(1);
}
