/**
 * 版本一致性校验（值无关不变量）
 *
 * @remarks
 * `@see docs/requirements/version-management.md` §6.9 / US-7
 *
 * 校验的是「版本号只能有一个来源」这一**结构性不变量**，与版本号取值无关——
 * 因此它**不会阻止人工提升版本号**（issue #45 裁定 #3）：
 * 人工只需修改 `version.json` 一个文件即可发布 major/minor。
 *
 * 违反项（非零退出）：
 * 1. `version.json` 缺失 / 结构非法 / 非纯数值三段（禁止 `v` 前缀，裁定 #1）
 * 2. `src/lib/version.ts` 未以 `version.json` 为来源（唯一读取点被改写）
 * 3. `src/` 下除访问器外仍有模块直接 import `package.json`（旁路版本来源）
 * 4. 已提交的 OpenAPI 生成物 `info.version` 与 SSoT 不一致（spec 版本漂移）
 *
 * 仅提示（不影响退出码）：`package.json#version` 与 SSoT 暂时不一致——
 * 由发布流程自动同步（禁止人工双写）。
 *
 * 用法：`bun run version:check`
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { jsonObject } from "@/lib/json";

import { VERSION_FILE } from "./lib/version-files";
import { parseVersion } from "./lib/version-plan";

/** 仓库根（CI 与本地均为当前工作目录） */
const REPO_ROOT = process.cwd();

/** 版本号唯一读取点（唯一允许 import package.json 的模块） */
const ACCESSOR_PATH = "src/lib/version.ts";

/** OpenAPI 生成物路径 */
const GENERATED_SPEC_PATH = "src/lib/openapi/generated/openapi.json";

/** 扫描的源码根目录 */
const SOURCE_ROOT = "src";

/** 校验输入（全部为原始文本，缺失为 null） */
export interface ConsistencyInput {
  /** `version.json` 内容 */
  versionFileRaw: string | null;
  /** 版本访问器源码内容 */
  accessorRaw: string | null;
  /** `package.json` 内容 */
  packageJsonRaw: string | null;
  /** 已提交的 OpenAPI 生成物内容 */
  generatedSpecRaw: string | null;
  /** `src/` 下直接 import `package.json` 的文件（相对仓库根，`/` 分隔） */
  packageJsonConsumers: string[];
}

/** 校验报告 */
export interface ConsistencyReport {
  /** 违反项（非空即失败） */
  violations: string[];
  /** 提示项（不失败） */
  notices: string[];
}

/**
 * 从 JSON 文本中读取顶层 version 字段。
 *
 * @param raw - JSON 文本
 * @returns version 文本；解析失败或字段缺失时为 null
 */
function readVersionField(raw: string): string | null {
  try {
    const parsed = jsonObject(JSON.parse(raw));
    return typeof parsed?.version === "string" ? parsed.version : null;
  } catch {
    return null;
  }
}

/**
 * 读取嵌套 `info.version` 字段。
 *
 * @param raw - OpenAPI spec 文本
 * @returns version 文本；解析失败或字段缺失时为 null
 */
function readSpecVersion(raw: string): string | null {
  try {
    const info = jsonObject(jsonObject(JSON.parse(raw))?.info);
    return typeof info?.version === "string" ? info.version : null;
  } catch {
    return null;
  }
}

/**
 * 校验版本一致性不变量。
 *
 * @param input - 校验输入
 * @returns 违反项与提示项
 */
export function checkVersionConsistency(input: ConsistencyInput): ConsistencyReport {
  const violations: string[] = [];
  const notices: string[] = [];

  const fileVersion = input.versionFileRaw === null ? null : readVersionField(input.versionFileRaw);
  if (fileVersion === null) {
    violations.push(`${VERSION_FILE} 缺失或缺少 version 字段（版本号唯一来源）`);
  } else if (parseVersion(fileVersion) === null) {
    violations.push(
      `${VERSION_FILE} 版本格式非法：${fileVersion}（要求纯数值三段，如 0.1.1，禁止 v 前缀）`,
    );
  }

  if (input.accessorRaw === null) {
    violations.push(`版本访问器缺失：${ACCESSOR_PATH}`);
  } else if (!input.accessorRaw.includes("version.json")) {
    violations.push(`${ACCESSOR_PATH} 未以 ${VERSION_FILE} 为版本来源（唯一读取点被改写）`);
  }

  const bypassConsumers = input.packageJsonConsumers.filter((file) => file !== ACCESSOR_PATH);
  if (bypassConsumers.length > 0) {
    violations.push(
      `以下模块绕过版本访问器直接 import package.json：${bypassConsumers.join(", ")}（应改为 import { APP_VERSION } from "@/lib/version"）`,
    );
  }

  if (input.generatedSpecRaw !== null && fileVersion !== null) {
    const specVersion = readSpecVersion(input.generatedSpecRaw);
    if (specVersion !== fileVersion) {
      violations.push(
        `OpenAPI 生成物 info.version=${specVersion ?? "缺失"} 与 ${VERSION_FILE} 的 ${fileVersion} 不一致（请重新执行 bun run openapi:generate）`,
      );
    }
  }

  const packageVersion =
    input.packageJsonRaw === null ? null : readVersionField(input.packageJsonRaw);
  if (packageVersion !== null && fileVersion !== null && packageVersion !== fileVersion) {
    notices.push(
      `package.json#version=${packageVersion} 与 ${VERSION_FILE} 的 ${fileVersion} 暂不一致：发布流程会自动同步（禁止人工双写）`,
    );
  }

  return { violations, notices };
}

/**
 * 递归收集源码文件（跳过测试文件与依赖目录）。
 *
 * @param dir - 绝对目录路径
 * @returns 绝对文件路径列表
 */
function walkSource(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const collected: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkSource(fullPath));
      continue;
    }
    if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".tsx")) continue;
    if (entry.name.includes(".test.")) continue;
    collected.push(fullPath);
  }
  return collected;
}

/**
 * 扫描 `src/` 下直接 import package.json 的模块。
 *
 * @returns 相对仓库根的文件路径（`/` 分隔）
 */
function findPackageJsonConsumers(): string[] {
  const pattern = /from\s+"[^"]*package\.json"/;
  return walkSource(join(REPO_ROOT, SOURCE_ROOT))
    .filter((file) => pattern.test(readFileSync(file, "utf8")))
    .map((file) => relative(REPO_ROOT, file).split(sep).join("/"));
}

/**
 * 读取文件内容（不存在返回 null）。
 *
 * @param relativePath - 相对仓库根路径
 * @returns 文件内容或 null
 */
function readIfExists(relativePath: string): string | null {
  const fullPath = join(REPO_ROOT, relativePath);
  return existsSync(fullPath) ? readFileSync(fullPath, "utf8") : null;
}

/**
 * 主流程：收集输入 → 校验 → 打印报告（有违反项则非零退出）。
 */
function main(): void {
  const report = checkVersionConsistency({
    versionFileRaw: readIfExists(VERSION_FILE),
    accessorRaw: readIfExists(ACCESSOR_PATH),
    packageJsonRaw: readIfExists("package.json"),
    generatedSpecRaw: readIfExists(GENERATED_SPEC_PATH),
    packageJsonConsumers: findPackageJsonConsumers(),
  });

  for (const notice of report.notices) process.stdout.write(`ℹ️ ${notice}\n`);
  if (report.violations.length === 0) {
    process.stdout.write("✅ 版本一致性校验通过（版本号唯一来源：version.json）\n");
    return;
  }
  for (const violation of report.violations) process.stderr.write(`❌ ${violation}\n`);
  process.exitCode = 1;
}

if (import.meta.main) main();
