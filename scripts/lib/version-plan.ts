/**
 * 版本规划纯函数（发布链路判定表）
 *
 * @remarks
 * `@see docs/requirements/version-management.md` §7.1
 *
 * 版本号唯一来源（SSoT）为仓库根 `version.json`，唯一写入者为 CI 发布流程。
 * 本模块只做纯计算（无 IO、无 git 调用），便于穷举判定表的所有分支：
 *
 * | 条件                        | 决策                              |
 * | --------------------------- | --------------------------------- |
 * | HEAD 已被发布 tag 覆盖      | skip（幂等，重跑安全）            |
 * | 版本非法 / tag 非法         | invalid（非零退出）               |
 * | 文件版本 < 最新 tag         | invalid（人工回退失误，须显式修正）|
 * | 文件版本 > 最新 tag         | release explicit（人工提升）      |
 * | 文件版本 = 最新 tag         | release increment（patch + 1）    |
 * | 无任何 tag                  | release explicit（首次发布）      |
 * | 手动指定 bump               | release manual（按 tag 进位）     |
 *
 * 版本号格式为**纯数值三段**（无 `v` 前缀，issue #45 裁定 #1）。
 */

/** 语义化版本三段（纯数值） */
export interface Semver {
  /** 主版本号 */
  major: number;
  /** 次版本号 */
  minor: number;
  /** 修订号 */
  patch: number;
}

/** 允许的递增位 */
export type BumpKind = "major" | "minor" | "patch";

/**
 * 发布决策。
 *
 * - `release`：应发布 `version`（`mode` 说明来源：explicit=人工改文件/首发、increment=自动 patch、manual=手动触发）
 * - `skip`：无需发布（HEAD 已有发布 tag，幂等）
 * - `invalid`：状态非法，调用方必须以非零码失败
 */
export type ReleaseDecision =
  | { kind: "release"; version: string; mode: "explicit" | "increment" | "manual"; reason: string }
  | { kind: "skip"; version: string; reason: string }
  | { kind: "invalid"; reason: string };

/** 严格三段纯数值版本（拒绝 `v` 前缀、前导零、预发布后缀、构建元数据） */
const STRICT_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** 规划入参 */
export interface PlanReleaseInput {
  /** `version.json` 中的版本（SSoT 当前值） */
  fileVersion: string;
  /** 仓库内最新的发布 tag（无 tag 时为 null） */
  latestTag: string | null;
  /** HEAD 是否已被发布 tag 覆盖（幂等判定） */
  headTagged: boolean;
  /** 手动指定的递增位（workflow_dispatch；未指定为 null） */
  requestedBump?: BumpKind | null;
}

/**
 * 解析纯数值三段版本。
 *
 * @param value - 待解析文本
 * @returns 解析结果；非法时为 null
 */
/** 解析成功的判定上下文 */
interface PlanContext {
  /** 文件版本（SSoT 当前值） */
  file: Semver;
  /** 最新发布 tag 版本（无 tag 为 null） */
  tag: Semver | null;
}

export function parseVersion(value: string): Semver | null {
  const matched = STRICT_SEMVER.exec(value);
  if (!matched) return null;
  const major = matched[1];
  const minor = matched[2];
  const patch = matched[3];
  if (major === undefined || minor === undefined || patch === undefined) return null;
  return { major: Number(major), minor: Number(minor), patch: Number(patch) };
}

/**
 * 格式化为纯数值文本。
 *
 * @param version - 版本三段
 * @returns 形如 `1.2.3` 的文本
 */
export function formatVersion(version: Semver): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}

/**
 * 比较两个版本。
 *
 * @param a - 左值
 * @param b - 右值
 * @returns a > b 返回 1，相等返回 0，a < b 返回 -1
 */
export function compareVersions(a: Semver, b: Semver): number {
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  return 0;
}

/**
 * 按位递增版本。
 *
 * @param version - 基线版本
 * @param kind - 递增位（major / minor / patch）
 * @returns 递增后的版本
 */
export function bumpVersion(version: Semver, kind: BumpKind): Semver {
  if (kind === "major") return { major: version.major + 1, minor: 0, patch: 0 };
  if (kind === "minor") return { major: version.major, minor: version.minor + 1, patch: 0 };
  return { major: version.major, minor: version.minor, patch: version.patch + 1 };
}

/**
 * 解析判定上下文（文件版本 + 最新 tag 版本；任一非法即返回 invalid 决策）。
 *
 * @param input - 规划入参
 * @returns 解析成功返回上下文；失败返回 invalid 决策
 */
function parseContext(
  input: PlanReleaseInput,
): { ok: true; context: PlanContext } | { ok: false; decision: ReleaseDecision } {
  const file = parseVersion(input.fileVersion);
  if (!file) {
    return {
      ok: false,
      decision: {
        kind: "invalid",
        reason: `version.json 版本非法：${input.fileVersion}（要求纯数值三段，如 0.1.1）`,
      },
    };
  }
  if (input.latestTag === null) return { ok: true, context: { file, tag: null } };
  const tag = parseVersion(input.latestTag);
  if (!tag) {
    return {
      ok: false,
      decision: { kind: "invalid", reason: `最新 tag 非法：${input.latestTag}（要求纯数值三段）` },
    };
  }
  return { ok: true, context: { file, tag } };
}

/**
 * 构造 skip 决策（HEAD 已被发布 tag 覆盖，重跑安全）。
 *
 * @param context - 判定上下文
 * @returns skip 决策
 */
function skipDecision(context: PlanContext): ReleaseDecision {
  return {
    kind: "skip",
    version: formatVersion(context.file),
    reason: "HEAD 已存在发布 tag，跳过（幂等）",
  };
}

/**
 * 构造手动 bump 决策（以最新 tag 为基线进位；目标必须高于当前版本，禁止回退）。
 *
 * @param file - 文件版本
 * @param tag - 最新 tag 版本
 * @param bump - 手动递增位
 * @returns 发布或 invalid 决策
 */
function manualBumpDecision(file: Semver, tag: Semver | null, bump: BumpKind): ReleaseDecision {
  const base = tag ?? file;
  const target = bumpVersion(base, bump);
  // 版本只能前进：手动 bump 的目标必须高于「文件版本与最新 tag 的较大者」
  const floor = tag && compareVersions(file, tag) > 0 ? file : (tag ?? file);
  if (compareVersions(target, floor) <= 0) {
    return {
      kind: "invalid",
      reason: `手动 ${bump} 目标 ${formatVersion(target)} 低于当前版本 ${formatVersion(floor)}（禁止版本回退）`,
    };
  }
  return {
    kind: "release",
    version: formatVersion(target),
    mode: "manual",
    reason: `手动 ${bump} 递增（基线 ${formatVersion(base)}）`,
  };
}

/**
 * 构造非手动场景的自动决策（首发 / 人工提升 / 自动递增 / 落后拒绝）。
 *
 * @param file - 文件版本
 * @param tag - 最新 tag 版本（无 tag 为 null）
 * @returns 发布或 invalid 决策
 */
function autoReleaseDecision(file: Semver, tag: Semver | null): ReleaseDecision {
  if (!tag) {
    return {
      kind: "release",
      version: formatVersion(file),
      mode: "explicit",
      reason: "首次发布（仓库内无历史 tag，原样发布版本配置）",
    };
  }
  const comparison = compareVersions(file, tag);
  if (comparison < 0) {
    return {
      kind: "invalid",
      reason: `version.json 版本 ${formatVersion(file)} 落后于已发布版本 ${formatVersion(tag)}（请先修正版本号后再合并）`,
    };
  }
  if (comparison > 0) {
    return {
      kind: "release",
      version: formatVersion(file),
      mode: "explicit",
      reason: `已人工提升版本（${formatVersion(tag)} → ${formatVersion(file)}）`,
    };
  }
  const next = formatVersion(bumpVersion(file, "patch"));
  return {
    kind: "release",
    version: next,
    mode: "increment",
    reason: `普通合并自动递增 patch（${formatVersion(file)} → ${next}）`,
  };
}

/**
 * 规划本次应发布的版本（判定表见模块注释）。
 *
 * @param input - 规划入参
 * @returns 发布决策（release / skip / invalid）
 */
export function planRelease(input: PlanReleaseInput): ReleaseDecision {
  const parsed = parseContext(input);
  if (!parsed.ok) return parsed.decision;
  if (input.headTagged) return skipDecision(parsed.context);
  const bump = input.requestedBump ?? null;
  if (bump !== null) return manualBumpDecision(parsed.context.file, parsed.context.tag, bump);
  return autoReleaseDecision(parsed.context.file, parsed.context.tag);
}

/**
 * 是否应创建 GitHub Release。
 *
 * @remarks
 * 规则（issue #45 修正版裁定）：GitHub Release 仅在**人工动作**时创建——
 * 人工改 `version.json`（explicit，典型为主/次版本提升）或手动触发
 * （manual）；普通合并的自动 patch 递增只推进版本号并打 tag，不建 Release，
 * 避免 Releases 页被日常合并淹没。
 *
 * @param decision - 发布决策
 * @returns 应创建 Release 时为 true
 */
export function shouldCreateRelease(decision: ReleaseDecision): boolean {
  return decision.kind === "release" && decision.mode !== "increment";
}
