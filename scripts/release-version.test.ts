import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * 版本发布 CLI 集成测试（真实 git，临时仓库 + bare 远端）
 *
 * `@see docs/requirements/version-management.md` §7.1
 *
 * - US-1：普通合并自动递增 patch；首发原样发布 0.1.1；重跑幂等
 * - US-3：人工提升版本原样发布；手动 bump 以最新 tag 为基线
 * - US-6：版本落后于已发布 tag → 非零退出且不产生 tag
 * - 副作用边界：发布提交只含版本文件；dry-run 不产生任何提交 / tag
 */
import { describe, expect, it } from "bun:test";

/** 被测 CLI 绝对路径（临时仓库以 cwd 指向被测仓库） */
const CLI = join(import.meta.dir, "release-version.ts");

/** 临时仓库环境（隔离全局 git 配置，避免用户签名 / hooks 干扰） */
interface Sandbox {
  /** 工作区路径 */
  work: string;
  /** bare 远端路径 */
  remote: string;
  /** 隔离后的全局 git 配置文件路径（空文件） */
  config: string;
  /** 清理临时目录 */
  cleanup: () => void;
}

/** git 命令执行结果 */
interface GitResult {
  /** 退出码 */
  code: number;
  /** 标准输出（已 trim） */
  stdout: string;
  /** 标准错误（已 trim） */
  stderr: string;
}

/**
 * 创建临时沙箱：bare 远端 + 已推送 main 的工作区。
 *
 * @param fileVersion - 初始 version.json 版本
 * @returns 沙箱句柄
 */
function createSandbox(fileVersion: string): Sandbox {
  const root = mkdtempSync(join(tmpdir(), "cp-release-"));
  const work = join(root, "work");
  const remote = join(root, "remote.git");
  const config = join(root, "gitconfig");
  writeFileSync(config, "");
  const env = sandboxEnv(config);

  // 沙箱自身 commit 走 -c 身份（runner 上无全局 git 身份；被测 CLI 必须自行提供）
  const git = (cwd: string, args: string[]): GitResult => {
    const finalArgs =
      args[0] === "commit" ? ["-c", "user.name=Sandbox", "-c", "user.email=sandbox@example.com", ...args] : args;
    const proc = Bun.spawnSync(["git", ...finalArgs], { cwd, env, stdout: "pipe", stderr: "pipe" });
    return {
      code: proc.exitCode ?? -1,
      stdout: proc.stdout.toString().trim(),
      stderr: proc.stderr.toString().trim(),
    };
  };

  git(root, ["init", "--bare", "--initial-branch=main", remote]);
  git(root, ["init", "--initial-branch=main", work]);
  writeFileSync(join(work, "version.json"), `{\n  "version": "${fileVersion}"\n}\n`);
  writeFileSync(
    join(work, "package.json"),
    `{\n  "name": "sandbox",\n  "version": "${fileVersion}",\n  "private": true\n}\n`,
  );
  git(work, ["add", "."]);
  git(work, ["commit", "-m", "chore: init sandbox"]);
  git(work, ["remote", "add", "origin", remote]);
  git(work, ["push", "-u", "origin", "main"]);

  return {
    work,
    remote,
    config,
    cleanup: () => {
      // Windows 下 git 进程可能短暂占用目录句柄：清理失败不影响断言结论
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        // 忽略：临时目录由系统回收
      }
    },
  };
}

/** 构造沙箱 git 环境变量（隔离全局/系统配置，关闭签名） */
function sandboxEnv(config: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.GIT_CONFIG_GLOBAL = config;
  env.GIT_CONFIG_SYSTEM = config;
  // 隔离 GitHub Release 创建（测试不触网）
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  return env;
}

/** 在沙箱工作区执行 git 并返回结果 */
function sandboxGit(box: Sandbox, args: string[]): GitResult {
  const finalArgs =
    args[0] === "commit" ? ["-c", "user.name=Sandbox", "-c", "user.email=sandbox@example.com", ...args] : args;
  const proc = Bun.spawnSync(["git", ...finalArgs], {
    cwd: box.work,
    env: sandboxEnv(box.config),
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: proc.exitCode ?? -1,
    stdout: proc.stdout.toString().trim(),
    stderr: proc.stderr.toString().trim(),
  };
}

/** 运行被测 CLI */
function runCli(box: Sandbox, args: string[]): { code: number; output: string } {
  const proc = Bun.spawnSync(["bun", CLI, ...args], {
    cwd: box.work,
    env: sandboxEnv(box.config),
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: proc.exitCode ?? -1,
    output: `${proc.stdout.toString()}${proc.stderr.toString()}`.trim(),
  };
}

/** 沙箱内递增序号（保证每次 commitAll 都有真实文件变更） */
let commitSequence = 0;

/**
 * 在沙箱内追加一个真实提交（模拟 PR 合并：改了业务文件、未改版本文件）。
 *
 * @param box - 沙箱句柄
 * @param message - 提交信息
 * @throws 提交失败时抛出（避免沙箱静默停留在旧 HEAD）
 */
function commitAll(box: Sandbox, message: string): void {
  commitSequence += 1;
  writeFileSync(join(box.work, `app-${commitSequence}.txt`), `change ${commitSequence}\n`);
  const added = sandboxGit(box, ["add", "."]);
  if (added.code !== 0) throw new Error(`sandbox git add 失败：${added.stderr}`);
  const committed = sandboxGit(box, ["commit", "-m", message]);
  if (committed.code !== 0) throw new Error(`sandbox git commit 失败：${committed.stderr}`);
}

/** 写入沙箱 version.json */
function writeVersionFile(box: Sandbox, version: string): void {
  writeFileSync(join(box.work, "version.json"), `{\n  "version": "${version}"\n}\n`);
}

/** 读取沙箱 version.json 版本 */
function readVersionFile(box: Sandbox): string {
  const parsed = JSON.parse(readFileSync(join(box.work, "version.json"), "utf8")) as { version: string };
  return parsed.version;
}

/** 读取沙箱 package.json 版本 */
function readPackageVersion(box: Sandbox): string {
  const parsed = JSON.parse(readFileSync(join(box.work, "package.json"), "utf8")) as { version: string };
  return parsed.version;
}

describe("release-version CLI（真实 git 沙箱）", () => {
  /**
   * 沙箱集成用例（每个用例真实起 git 进程 + 子进程 CLI，需放宽超时）。
   *
   * @param name - 用例名
   * @param fn - 用例体
   */
  const sandboxTest = (name: string, fn: () => void): void => {
    it(name, fn, 30_000);
  };

  sandboxTest("US-1：无历史 tag 的首发 → 原样发布 0.1.1，并同步 package.json", () => {
    const box = createSandbox("0.1.1");
    try {
      const result = runCli(box, []);
      expect(result.code).toBe(0);
      expect(result.output).toContain("0.1.1");

      const tags = sandboxGit(box, ["tag", "--list"]).stdout.split("\n").filter(Boolean);
      expect(tags).toEqual(["0.1.1"]);

      // 发布提交只允许改动版本文件
      const changed = sandboxGit(box, ["show", "--name-only", "--pretty=format:", "HEAD"])
        .stdout.split("\n")
        .filter(Boolean);
      expect(changed.toSorted()).toEqual(["package.json", "version.json"]);

      expect(readVersionFile(box)).toBe("0.1.1");
      expect(readPackageVersion(box)).toBe("0.1.1");
      // 远端已收到 tag
      expect(sandboxGit(box, ["ls-remote", "--tags", "origin"]).stdout).toContain("refs/tags/0.1.1");
    } finally {
      box.cleanup();
    }
  });

  sandboxTest("US-1：普通合并（版本未改）→ 自动递增 patch；重跑幂等", () => {
    const box = createSandbox("0.1.1");
    try {
      expect(runCli(box, []).code).toBe(0);

      commitAll(box, "feat: 普通业务合并");
      const second = runCli(box, []);
      expect(second.code).toBe(0);
      expect(second.output).toContain("0.1.2");
      // 修正裁定：自动递增只推进版本号与 tag，不创建 GitHub Release
      expect(second.output).toContain("版本推进");
      expect(second.output).not.toContain("发布版本");
      expect(readVersionFile(box)).toBe("0.1.2");
      expect(readPackageVersion(box)).toBe("0.1.2");

      // 幂等：再跑一次不产生新版本
      const third = runCli(box, []);
      expect(third.code).toBe(0);
      expect(third.output).toContain("跳过");
      expect(sandboxGit(box, ["tag", "--list"]).stdout.split("\n").filter(Boolean).toSorted()).toEqual([
        "0.1.1",
        "0.1.2",
      ]);
    } finally {
      box.cleanup();
    }
  });

  sandboxTest("US-3：人工把版本提升到 0.2.0 → 原样发布（不叠加递增），无需额外提交", () => {
    const box = createSandbox("0.1.1");
    try {
      expect(runCli(box, []).code).toBe(0);

      writeVersionFile(box, "0.2.0");
      writeFileSync(
        join(box.work, "package.json"),
        `{\n  "name": "sandbox",\n  "version": "0.2.0",\n  "private": true\n}\n`,
      );
      commitAll(box, "chore: 人工提升次版本号");

      const result = runCli(box, []);
      expect(result.code).toBe(0);
      expect(result.output).toContain("0.2.0");
      // 人工提升（file > tag）属发布型运行：应走 Release 创建路径
      expect(result.output).toContain("发布版本");
      expect(sandboxGit(box, ["tag", "--points-at", "HEAD"]).stdout).toBe("0.2.0");
      expect(readVersionFile(box)).toBe("0.2.0");
    } finally {
      box.cleanup();
    }
  });

  sandboxTest("US-3：手动 bump minor（--bump minor）以最新 tag 为基线进位", () => {
    const box = createSandbox("0.1.1");
    try {
      expect(runCli(box, []).code).toBe(0);
      commitAll(box, "feat: 待发布变更");

      const result = runCli(box, ["--bump", "minor"]);
      expect(result.code).toBe(0);
      expect(result.output).toContain("0.2.0");
      // 手动触发属发布型运行：应走 Release 创建路径
      expect(result.output).toContain("发布版本");
      expect(readVersionFile(box)).toBe("0.2.0");
    } finally {
      box.cleanup();
    }
  });

  sandboxTest("US-6：版本落后于已发布 tag → 非零退出且不产生新 tag", () => {
    const box = createSandbox("0.1.1");
    try {
      expect(runCli(box, []).code).toBe(0);

      writeVersionFile(box, "0.1.0");
      commitAll(box, "chore: 误将版本回退");

      const result = runCli(box, []);
      expect(result.code).not.toBe(0);
      expect(result.output).toContain("落后");
      expect(sandboxGit(box, ["tag", "--list"]).stdout.split("\n").filter(Boolean)).toEqual(["0.1.1"]);
    } finally {
      box.cleanup();
    }
  });

  sandboxTest("dry-run 只输出计划，不产生提交与 tag", () => {
    const box = createSandbox("0.1.1");
    try {
      const before = sandboxGit(box, ["rev-parse", "HEAD"]).stdout;

      const result = runCli(box, ["--dry-run"]);
      expect(result.code).toBe(0);
      expect(result.output).toContain("0.1.1");
      expect(sandboxGit(box, ["rev-parse", "HEAD"]).stdout).toBe(before);
      expect(sandboxGit(box, ["tag", "--list"]).stdout).toBe("");
    } finally {
      box.cleanup();
    }
  });

  sandboxTest("非法版本格式 → 非零退出（禁止 v 前缀 / 非三段）", () => {
    const box = createSandbox("v0.1.1");
    try {
      const result = runCli(box, []);
      expect(result.code).not.toBe(0);
      expect(result.output).toContain("版本非法");
    } finally {
      box.cleanup();
    }
  });
});
