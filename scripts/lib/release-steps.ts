/**
 * 发布链路 IO 步骤（git / 文件 / gh 副作用层）
 *
 * @remarks
 * `@see docs/requirements/version-management.md` §7.1
 *
 * 本模块承载发布流程的全部副作用（读版本文件、同步版本文件、提交、打 tag、
 * 推送、GitHub Release），供 `scripts/release-version.ts` 编排调用；
 * 判定逻辑在 `version-plan.ts`（纯函数），越界闸门在 `version-files.ts`（纯函数）。
 * 拆分目的：单一文件复杂度可控、编排层可读。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { jsonObject } from "@/lib/json";

import {
  applyVersionToPackageJson,
  assertVersionOnlyChanges,
  PACKAGE_FILE,
  renderVersionFile,
  VERSION_FILE,
} from "./version-files";
import { compareVersions, parseVersion } from "./version-plan";
import type { Semver } from "./version-plan";

/** 仓库根（CI 与本地均为当前工作目录） */
export const REPO_ROOT = process.cwd();

/** 推送竞争的最大重试次数 */
export const MAX_PUSH_ATTEMPTS = 3;

/** 发布提交的机器人身份（不触发新的 workflow：`GITHUB_TOKEN` 推送受递归防护） */
export const BOT_NAME = "github-actions[bot]";
export const BOT_EMAIL = "41898282+github-actions[bot]@users.noreply.github.com";

/** 命令执行结果 */
export interface CommandResult {
  /** 退出码 */
  code: number;
  /** 标准输出（已 trim） */
  stdout: string;
  /** 标准错误（已 trim） */
  stderr: string;
}

/**
 * 执行命令并捕获输出（不抛错；argv 数组调用，无 shell 注入面）。
 *
 * @param command - 命令与参数
 * @param cwd - 工作目录
 * @param extraEnv - 额外环境变量
 * @returns 退出码与输出
 */
export function run(
  command: string[],
  cwd: string,
  extraEnv: Record<string, string> = {},
): CommandResult {
  const proc = Bun.spawnSync(command, {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...extraEnv },
  });
  return {
    code: proc.exitCode ?? -1,
    stdout: proc.stdout.toString().trim(),
    stderr: proc.stderr.toString().trim(),
  };
}

/**
 * 执行 git 命令。
 *
 * @param args - git 参数
 * @returns 退出码与输出
 */
export function git(args: string[]): CommandResult {
  return run(["git", ...args], REPO_ROOT);
}

/**
 * 读取版本配置中的版本号。
 *
 * @returns version.json 中的版本文本
 * @throws 文件缺失或结构非法时抛出
 */
export function readFileVersion(): string {
  const raw = jsonObject(JSON.parse(readFileSync(join(REPO_ROOT, VERSION_FILE), "utf8")));
  if (typeof raw?.version !== "string") throw new Error(`${VERSION_FILE} 缺少 version 字段`);
  return raw.version;
}

/**
 * 取仓库内最新的发布 tag（纯数值三段版本，按版本序比较）。
 *
 * @returns 最新版本文本；无合法 tag 时返回 null
 */
export function latestTag(): string | null {
  const listed = git(["tag", "--list"]).stdout.split("\n").filter(Boolean);
  let latest: { text: string; parsed: Semver } | null = null;
  for (const tag of listed) {
    const parsed = parseVersion(tag);
    if (!parsed) continue;
    if (latest === null || compareVersions(parsed, latest.parsed) > 0)
      latest = { text: tag, parsed };
  }
  return latest === null ? null : latest.text;
}

/**
 * 取指向 HEAD 的发布 tag（幂等判定用）。
 *
 * @returns HEAD 上的发布版本；无则为 null
 */
export function headReleaseTag(): string | null {
  const listed = git(["tag", "--points-at", "HEAD"]).stdout.split("\n").filter(Boolean);
  return listed.find((tag) => parseVersion(tag) !== null) ?? null;
}

/**
 * 同步版本文件到目标版本（最小改动：内容一致则不写）。
 *
 * @param version - 目标版本
 * @returns 是否有文件被改动
 * @throws package.json 定位失败时抛出（不产出半成品）
 */
export function syncVersionFiles(version: string): boolean {
  let changed = false;

  const versionPath = join(REPO_ROOT, VERSION_FILE);
  const rendered = renderVersionFile(version);
  if (readFileSync(versionPath, "utf8") !== rendered) {
    writeFileSync(versionPath, rendered);
    changed = true;
  }

  const packagePath = join(REPO_ROOT, PACKAGE_FILE);
  const source = readFileSync(packagePath, "utf8");
  const applied = applyVersionToPackageJson(source, version);
  if (!applied.ok) throw new Error(applied.reason);
  if (applied.content !== source) {
    writeFileSync(packagePath, applied.content);
    changed = true;
  }

  return changed;
}

/**
 * 校验工作区干净（发布提交不得夹带未提交改动）。
 *
 * @throws 工作区有未提交改动时抛出
 */
export function ensureCleanTree(): void {
  const status = git(["status", "--porcelain"]).stdout;
  if (status.length > 0) {
    throw new Error(`工作区不干净，拒绝发布：\n${status}`);
  }
}

/**
 * 提交版本文件改动（仅允许版本文件，越界即失败）。
 *
 * @param version - 目标版本
 * @throws 暂存区越界或提交失败时抛出
 */
export function commitVersionBump(version: string): void {
  const staged = git(["add", VERSION_FILE, PACKAGE_FILE]);
  if (staged.code !== 0) throw new Error(`git add 失败：${staged.stderr}`);

  const files = git(["diff", "--cached", "--name-only"]).stdout.split("\n").filter(Boolean);
  const guard = assertVersionOnlyChanges(files);
  if (!guard.ok) {
    throw new Error(`发布提交越界（仅允许版本文件）：${guard.unexpected.join(", ")}`);
  }

  const committed = run(
    [
      "git",
      "-c",
      `user.name=${BOT_NAME}`,
      "-c",
      `user.email=${BOT_EMAIL}`,
      "commit",
      "-m",
      `chore(release): ${version}`,
    ],
    REPO_ROOT,
  );
  if (committed.code !== 0) throw new Error(`发布提交失败：${committed.stderr}`);
}

/**
 * 判断远端是否已存在同名发布 tag（唯一性预检）。
 *
 * @param version - 目标版本
 * @returns 远端已存在时为 true
 */
export function remoteHasTag(version: string): boolean {
  return git(["ls-remote", "--tags", "origin", version]).stdout.length > 0;
}

/**
 * 打 annotated tag（纯数值版本）。
 *
 * @param version - 目标版本
 * @returns 是否成功
 */
export function createTag(version: string): boolean {
  // runner 上无全局 git 身份：tagger 与 commit 一致使用机器人身份
  const result = run(
    [
      "git",
      "-c",
      `user.name=${BOT_NAME}`,
      "-c",
      `user.email=${BOT_EMAIL}`,
      "tag",
      "-a",
      version,
      "-m",
      `release ${version}`,
    ],
    REPO_ROOT,
  );
  if (result.code !== 0) {
    process.stderr.write(`⚠️ 打 tag ${version} 失败：${result.stderr}\n`);
    return false;
  }
  return true;
}

/**
 * 推送发布提交与 tag。
 *
 * @param version - 目标版本
 * @returns 是否全部推送成功
 */
export function pushRelease(version: string): boolean {
  // --no-verify：发布 commit 仅含版本文件（version.json/package.json），其源
  // commit 已过本地全套门禁；CI 停摆兜底场景（#45）下 pre-push 的主干保护
  // 会拦截 HEAD:main 直推（非合并/无 (#N) 后缀），发布推送是受控例外。
  const commit = git(["push", "--no-verify", "origin", "HEAD:main"]);
  if (commit.code !== 0) {
    process.stderr.write(`⚠️ 推送 main 失败：${commit.stderr}\n`);
    return false;
  }
  const tagPush = git(["push", "origin", version]);
  if (tagPush.code !== 0) {
    process.stderr.write(`⚠️ 推送 tag ${version} 失败：${tagPush.stderr}\n`);
    return false;
  }
  return true;
}

/**
 * 重新拉取远端 main 与全部 tag（重算前的状态刷新）。
 */
export function fetchTags(): void {
  git(["fetch", "origin", "--tags", "--force"]);
}

/**
 * 回滚本地发布状态（丢弃本次提交与 tag），用于推送竞争后的重算。
 *
 * @param version - 本次尝试的版本
 */
export function rollbackLocalRelease(version: string): void {
  git(["tag", "-d", version]);
  git(["fetch", "origin", "--tags", "--force"]);
  git(["reset", "--hard", "origin/main"]);
}

/**
 * 确保 GitHub Release 存在（幂等；无 token 时跳过并提示）。
 *
 * @param version - 发布版本
 * @throws Release 创建失败时抛出
 */
export function ensureRelease(version: string): void {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? null;
  if (token === null || token.length === 0) {
    process.stdout.write("ℹ️ 未提供 GH_TOKEN / GITHUB_TOKEN：跳过 GitHub Release 创建\n");
    return;
  }

  const viewed = run(["gh", "release", "view", version], REPO_ROOT, { GH_TOKEN: token });
  if (viewed.code === 0) {
    process.stdout.write(`ℹ️ GitHub Release ${version} 已存在（幂等）\n`);
    return;
  }

  const created = run(
    ["gh", "release", "create", version, "--title", version, "--generate-notes"],
    REPO_ROOT,
    { GH_TOKEN: token },
  );
  if (created.code !== 0) throw new Error(`GitHub Release 创建失败：${created.stderr}`);
  process.stdout.write(`✅ GitHub Release ${version} 已创建\n`);
}

/**
 * 写入 GitHub Actions 作业摘要（非 CI 环境静默跳过）。
 *
 * @param lines - 摘要行（Markdown）
 */
export function appendStepSummary(lines: string[]): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath === undefined || summaryPath.length === 0) return;
  writeFileSync(summaryPath, `${lines.join("\n")}\n`, { flag: "a" });
}

/**
 * 输出发布摘要（stdout + CI 作业摘要）。
 *
 * @param version - 发布版本
 * @param tag - 最终 tag（skip 时为 HEAD 上的 tag）
 * @param reason - 决策依据（来自判定表）
 */
export function reportRelease(version: string, tag: string, reason: string): void {
  process.stdout.write(`✅ 发布版本：${version}（tag ${tag}）— ${reason}\n`);
  appendStepSummary([
    "## 版本发布",
    "",
    `- 版本：\`${version}\``,
    `- tag：\`${tag}\``,
    `- 依据：${reason}`,
    "",
    "> 镜像构建取本 tag 指向的提交（该提交已含同步后的 version.json）。",
  ]);
}

/**
 * 取 HEAD 短 SHA（发布摘要用）。
 *
 * @returns 12 位短 SHA
 */
export function shortHead(): string {
  return git(["rev-parse", "--short=12", "HEAD"]).stdout;
}
