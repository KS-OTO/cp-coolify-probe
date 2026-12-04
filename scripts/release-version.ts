/**
 * 版本发布 CLI（CI 唯一的版本号写入者）
 *
 * @remarks
 * `@see docs/requirements/version-management.md` §7.1
 *
 * 职责（幂等、可重跑）：
 * 1. 读取 `version.json`（SSoT）与仓库内最新发布 tag，按判定表算出本次应发布版本
 * 2. 需要递增时同步 `version.json` + `package.json#version` 并提交（仅这两个文件，越界即失败）
 * 3. 打 annotated tag（**纯数值，无 `v` 前缀**）并推送 main 与 tag
 * 4. 仅**人工动作**创建 GitHub Release（人工改 `version.json` 提升版本，或手动触发；
 *    普通合并的自动递增只推进版本号与 tag，不建 Release——issue #45 修正裁定）
 *
 * 幂等与唯一性：
 * - HEAD 已被发布 tag 覆盖 → 跳过（重跑安全；此时仍会补齐缺失的 Release）
 * - 目标 tag 已存在于远端 / 推送被抢先 → 重新拉取重算，最多 3 次；仍冲突则非零退出（绝不重号）
 *
 * 分层：判定表在 `lib/version-plan.ts`（纯函数）、越界闸门在 `lib/version-files.ts`
 * （纯函数）、git/文件/gh 副作用在 `lib/release-steps.ts`；本文件只做编排。
 *
 * 用法：
 * `bun scripts/release-version.ts [--bump major|minor|patch] [--dry-run]`
 */
import {
  MAX_PUSH_ATTEMPTS,
  commitVersionBump,
  createTag,
  ensureCleanTree,
  ensureRelease,
  fetchTags,
  headReleaseTag,
  appendStepSummary,
  latestTag,
  pushRelease,
  readFileVersion,
  remoteHasTag,
  reportRelease,
  rollbackLocalRelease,
  shortHead,
  syncVersionFiles,
} from "./lib/release-steps";
import {
  planRelease,
  shouldCreateRelease,
  type BumpKind,
  type ReleaseDecision,
} from "./lib/version-plan";

/** CLI 选项 */
interface Options {
  /** 仅计算并打印计划，不产生任何副作用 */
  dryRun: boolean;
  /** 手动指定的递增位（workflow_dispatch） */
  bump: BumpKind | null;
}

/** 单次发布尝试的结局 */
type AttemptOutcome =
  | { outcome: "published"; version: string }
  | { outcome: "retry"; reason: string }
  | { outcome: "terminal"; decision: ReleaseDecision };

/**
 * 解析递增位（拒绝非法取值）。
 *
 * @param value - 原始取值（可能为空串 / auto / undefined）
 * @returns 递增位；未指定时返回 null
 * @throws 取值非法时抛出
 */
function parseBump(value: string | undefined): BumpKind | null {
  if (value === undefined || value.length === 0 || value === "auto") return null;
  if (value === "major" || value === "minor" || value === "patch") return value;
  throw new Error(`非法递增位：${value}（仅支持 major / minor / patch / auto）`);
}

/**
 * 解析 CLI 选项（argv 优先，其次 workflow 注入的 `INPUT_*` 环境变量）。
 *
 * @param argv - 命令行参数
 * @returns 选项
 */
function parseArgs(argv: string[]): Options {
  let bumpValue = process.env.INPUT_BUMP;
  let dryRun = (process.env.INPUT_DRY_RUN ?? "").toLowerCase() === "true";
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dry-run") dryRun = true;
    else if (arg === "--bump") bumpValue = argv[index + 1];
  }
  return { dryRun, bump: parseBump(bumpValue) };
}

/**
 * 发布失败统一出口（非零退出语义）。
 *
 * @param reason - 失败原因
 */
function fail(reason: string): void {
  process.stderr.write(`❌ 版本发布失败：${reason}\n`);
  process.exitCode = 1;
}

/**
 * 规划本次发布（每次尝试前重新读取 tag 与版本配置，保证并发竞争下收敛）。
 *
 * @param bump - 手动递增位
 * @returns 发布决策
 */
function planCurrent(bump: BumpKind | null): ReleaseDecision {
  return planRelease({
    fileVersion: readFileVersion(),
    latestTag: latestTag(),
    headTagged: headReleaseTag() !== null,
    requestedBump: bump,
  });
}

/**
 * 处理终止型决策（invalid 报错；skip 幂等收敛并补齐 Release）。
 *
 * @param decision - 终止型决策
 * @param releaseWanted - 本次是否为发布型运行（dispatch；skip 时据此补建 Release）
 */
function handleTerminal(decision: ReleaseDecision, releaseWanted: boolean): void {
  if (decision.kind === "invalid") {
    fail(decision.reason);
    return;
  }
  const tag = headReleaseTag() ?? decision.version;
  process.stdout.write(`️ 跳过发布：${decision.reason}（当前 ${decision.version}）\n`);
  // 仅发布型运行补建缺失的 Release；自动递增不建 Release（issue #45 修正裁定）
  if (releaseWanted) ensureRelease(tag);
  if (releaseWanted) reportRelease(decision.version, tag, decision.reason);
}

/**
 * 打印 dry-run 计划（不产生任何副作用；调用前已确保 decision 为 release）。
 *
 * @param decision - 发布决策
 */
function reportDryRun(decision: Extract<ReleaseDecision, { kind: "release" }>): void {
  process.stdout.write(
    ` [dry-run] 计划发布 ${decision.version}（${decision.mode}）— ${decision.reason}\n`,
  );
}

/**
 * 发布单个版本（同步版本文件 → 提交 → 打 tag → 推送）。
 *
 * @param version - 目标版本
 * @returns 失败原因；成功为 null
 */
function publishVersion(version: string): string | null {
  const changed = syncVersionFiles(version);
  if (changed) commitVersionBump(version);
  if (!createTag(version)) {
    rollbackLocalRelease(version);
    return `打 tag ${version} 失败`;
  }
  if (!pushRelease(version)) {
    rollbackLocalRelease(version);
    return `推送 ${version} 失败`;
  }
  return null;
}

/**
 * 执行一次发布尝试（重算判定 → 终止处理 / 唯一性预检 / 发布）。
 *
 * @param bump - 手动递增位
 * @returns 尝试结局
 */
function runAttempt(bump: BumpKind | null): AttemptOutcome {
  const decision = planCurrent(bump);
  if (decision.kind !== "release") return { outcome: "terminal", decision };

  const version = decision.version;
  if (remoteHasTag(version)) {
    return { outcome: "retry", reason: `远端已存在 tag ${version}，需重新拉取重算` };
  }

  const failure = publishVersion(version);
  if (failure !== null) return { outcome: "retry", reason: failure };

  if (shouldCreateRelease(decision)) {
    ensureRelease(version);
    reportRelease(version, version, decision.reason);
  } else {
    // 自动递增：仅推进版本号与 tag，不创建 Release（issue #45 修正裁定）
    process.stdout.write(`🏷️ 版本推进：${version}（tag 已更新；自动递增不创建 Release）\n`);
    appendStepSummary([`- 版本推进：\`${version}\`（自动递增，无 Release）`]);
  }
  return { outcome: "published", version };
}

/**
 * 带重试的发布循环（推送竞争时重新拉取重算；耗尽则非零退出）。
 *
 * @param bump - 手动递增位
 */
async function executeRelease(bump: BumpKind | null): Promise<void> {
  for (let attempt = 1; attempt <= MAX_PUSH_ATTEMPTS; attempt += 1) {
    const outcome = runAttempt(bump);
    if (outcome.outcome === "terminal") {
      handleTerminal(outcome.decision, bump !== null);
      return;
    }
    if (outcome.outcome === "published") {
      process.stdout.write(`📦 镜像构建请取 tag ${outcome.version}（提交 ${shortHead()}）\n`);
      return;
    }
    fetchTags();
    process.stderr.write(`⚠️ ${outcome.reason}，重新拉取重算（第 ${attempt} 次）\n`);
  }
  fail(`推送竞争重试 ${MAX_PUSH_ATTEMPTS} 次仍失败，请重跑本 job（幂等）`);
}

/**
 * 主流程：规划 → dry-run 快速返回 → 终止处理 → 带重试的发布。
 */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const decision = planCurrent(options.bump);

  if (decision.kind === "invalid") {
    fail(decision.reason);
    return;
  }
  if (decision.kind === "skip") {
    handleTerminal(decision, options.bump !== null);
    return;
  }
  if (options.dryRun) {
    reportDryRun(decision);
    return;
  }

  ensureCleanTree();
  process.stdout.write(` 开始发布（当前版本配置 ${readFileVersion()}）\n`);
  await executeRelease(options.bump);
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(
      `❌ 版本发布异常：${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
