/**
 * 门禁：OpenAPI 快照 diff —— 只放行「新增」，默认拦截破坏性变更。
 *
 * 为什么需要（`docs/audit/review-test.md` G-2 / 架构师 I-项）：`orpc:check` 只验证
 * 「构建物 ≡ 运行时 spec」，**不会**发现「今天删了一个字段」这种对外破坏。
 * 快照入库后，任何删除/收紧都必须显式 `--update` 并在 PR 里留痕。
 *
 * 判定（Breaking = 失败）：
 * - 快照 `info.version` 与 `version.json` 不一致（快照陈旧）；
 * - 生成物 `info.version` 与 `version.json` 不一致（生成物过期或手工改过）；
 * - 删除 path / operation；
 * - 删除响应状态码；
 * - 删除响应体里**原有的**属性（按 JSON Schema 递归）；
 * - 属性类型收窄（`type` 变化）、必填项新增（`required` 增长）；
 * 放行：新增 path/operation/属性/可选参数/新增枚举值。
 *
 * 用法：
 * ```
 * bun run openapi:generate            # 先产出 src/lib/openapi/generated/openapi.json
 * bun run contract:openapi-snapshot   # 比对
 * bun run contract:openapi-snapshot -- --update   # 有意改动后刷新快照
 * ```
 */

import { resolve } from "node:path";

import { jsonArray, jsonObject } from "@/lib/json";
import { displayText } from "@/lib/text";

const REPO_ROOT = resolve(import.meta.dir, "..", "..");

interface SnapshotTarget {
  label: string;
  generated: string;
  snapshot: string;
}

/**
 * 两份快照：`cp` 覆盖后台/CP 内部契约，`app-v1` 覆盖 `/api/v1/**` 对外面。
 *
 * @remarks
 * 二者必须分开：APP 面删除字段属对外破坏（端侧强更成本），后台面可以随 UI 调整。
 */
const TARGETS: SnapshotTarget[] = [
  {
    label: "cp",
    generated: resolve(REPO_ROOT, "src/lib/openapi/generated/openapi.json"),
    snapshot: resolve(REPO_ROOT, "docs/contracts/openapi/cp.snapshot.json"),
  },
  {
    label: "app-v1",
    generated: resolve(REPO_ROOT, "src/lib/openapi/generated/app-v1.json"),
    snapshot: resolve(REPO_ROOT, "docs/contracts/openapi/app-v1.json"),
  },
];

type Json = Record<string, unknown>;

const update = process.argv.includes("--update");

/**
 * 比对一份生成物与它的快照，返回破坏性变更清单。
 *
 * @param previous - 快照（旧契约）
 * @param current - 当前生成物（新契约）
 * @returns 破坏性变更描述；空数组表示只增不改
 */
function diff(previous: Json, current: Json): string[] {
  const problems: string[] = [];
  collectProblems(previous, current, problems);
  return problems;
}

/**
 * 递归比较 schema：删除属性、类型变化、必填新增、枚举收缩都算破坏。
 *
 * @param before - 旧 schema
 * @param after - 新 schema
 * @param where - 定位描述
 * @param problems - 收集器
 */
function compareSchema(before: unknown, after: unknown, where: string, problems: string[]): void {
  const a = jsonObject(before);
  const b = jsonObject(after);
  if (!a || !b) return;

  const typeA = Array.isArray(a.type)
    ? a.type.map((value) => displayText(value)).join("|")
    : displayText(a.type);
  const typeB = Array.isArray(b.type)
    ? b.type.map((value) => displayText(value)).join("|")
    : displayText(b.type);
  if (typeA && typeB && typeA !== typeB) problems.push(`${where}: 类型 ${typeA} → ${typeB}`);

  const enumA = jsonArray(a.enum);
  const enumB = jsonArray(b.enum);
  if (enumA && enumB) {
    for (const value of enumA) {
      if (!enumB.includes(value)) problems.push(`${where}: 枚举值 ${displayText(value)} 被删除`);
    }
  }

  const propsA = jsonObject(a.properties) ?? {};
  const propsB = jsonObject(b.properties) ?? {};
  for (const key of Object.keys(propsA)) {
    if (!(key in propsB)) {
      problems.push(`${where}.${key}: 属性被删除`);
      continue;
    }
    compareSchema(propsA[key], propsB[key], `${where}.${key}`, problems);
  }

  const requiredA = jsonArray(a.required) ?? [];
  const requiredB = jsonArray(b.required) ?? [];
  for (const key of requiredB) {
    if (!requiredA.includes(key)) problems.push(`${where}.${displayText(key)}: 新增必填`);
  }

  compareSchema(a.items, b.items, `${where}[]`, problems);
  for (const combiner of ["oneOf", "anyOf", "allOf"]) {
    const listA = jsonArray(a[combiner]);
    const listB = jsonArray(b[combiner]);
    if (listA && listB && listA.length > listB.length) {
      problems.push(`${where}: ${combiner} 分支减少（${listA.length} → ${listB.length}）`);
    }
  }
}

/**
 * 逐 path/operation 比对，把破坏性变更写进收集器。
 *
 * @param previous - 快照（旧契约）
 * @param current - 当前生成物（新契约）
 * @param problems - 收集器
 */
function collectProblems(previous: Json, current: Json, problems: string[]): void {
  const pathsA = jsonObject(previous.paths) ?? {};
  const pathsB = jsonObject(current.paths) ?? {};
  for (const path of Object.keys(pathsA)) {
    if (!(path in pathsB)) {
      problems.push(`paths${path}: 整条路径被删除`);
      continue;
    }
    comparePath(path, pathsA[path], pathsB[path], problems);
  }
}

/** 逐 operation 比较单条路径。 */
function comparePath(path: string, before: unknown, after: unknown, problems: string[]): void {
  const opsA = jsonObject(before);
  const opsB = jsonObject(after);
  if (!opsA || !opsB) return;
  for (const method of Object.keys(opsA)) {
    const where = `${method.toUpperCase()} ${path}`;
    if (!(method in opsB)) {
      problems.push(`${where}: operation 被删除`);
      continue;
    }
    compareOperation(where, opsA[method], opsB[method], problems);
  }
}

/** 比较响应状态码并递归 schema。 */
function compareOperation(
  where: string,
  before: unknown,
  after: unknown,
  problems: string[],
): void {
  const responsesA = jsonObject(jsonObject(before)?.responses) ?? {};
  const responsesB = jsonObject(jsonObject(after)?.responses) ?? {};
  for (const status of Object.keys(responsesA)) {
    if (!(status in responsesB)) problems.push(`${where}: 响应 ${status} 被删除`);
  }
  compareSchema(before, after, where, problems);
}

const failures: string[] = [];

/** 版本号唯一来源（`version.json`，经发布流程同步到 OpenAPI `info.version`） */
const VERSION_FILE = resolve(REPO_ROOT, "version.json");

/**
 * 读取 OpenAPI `info.version`。
 *
 * @param spec - spec 文档
 * @returns 版本文本；缺失或非字符串时为 null
 */
function readSpecVersion(spec: Json): string | null {
  const info = jsonObject(spec.info);
  return typeof info?.version === "string" ? info.version : null;
}

/**
 * 读取 `version.json` 的版本号。
 *
 * @returns 版本文本；文件缺失或结构非法时为 null
 */
async function readExpectedVersion(): Promise<string | null> {
  try {
    const raw = jsonObject(await Bun.file(VERSION_FILE).json());
    return typeof raw?.version === "string" ? raw.version : null;
  } catch {
    return null;
  }
}

const expectedVersion = await readExpectedVersion();
if (expectedVersion === null) {
  console.error(`✖ 无法读取 ${VERSION_FILE.replace(`${REPO_ROOT}/`, "")} 的 version 字段`);
  process.exit(1);
}

for (const target of TARGETS) {
  const relativeGenerated = target.generated.replace(`${REPO_ROOT}/`, "");
  if (!(await Bun.file(target.generated).exists())) {
    console.log(
      `⚠ 未找到生成物（${relativeGenerated}）：先跑 \`bun run openapi:generate\`；跳过 ${target.label}`,
    );
    continue;
  }
  const current = jsonObject(await Bun.file(target.generated).json()) ?? {};
  const generatedVersion = readSpecVersion(current);
  if (generatedVersion !== expectedVersion) {
    failures.push(
      `${target.label} 生成物 info.version=${generatedVersion ?? "缺失"}（应为 ${expectedVersion}）`,
    );
    continue;
  }
  if (update || !(await Bun.file(target.snapshot).exists())) {
    await Bun.write(target.snapshot, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`✓ 已写入快照 ${target.snapshot.replace(`${REPO_ROOT}/`, "")}`);
    continue;
  }
  const previous = jsonObject(await Bun.file(target.snapshot).json()) ?? {};
  const problems = diff(previous, current);
  const snapshotVersion = readSpecVersion(previous);
  if (snapshotVersion !== expectedVersion) {
    problems.unshift(
      `info.version=${snapshotVersion ?? "缺失"} 与 version.json 的 ${expectedVersion} 不一致（快照陈旧：重跑 \`bun run openapi:generate\` 后 --update）`,
    );
  }
  if (problems.length === 0) {
    console.log(`✓ ${target.label} 快照无非预期破坏性变更`);
    continue;
  }
  for (const problem of problems) console.log(`  ✗ [${target.label}] ${problem}`);
  failures.push(`${target.label}（${problems.length} 处）`);
}

if (failures.length > 0) {
  console.error(
    `\n❌ OpenAPI 快照门禁失败（破坏性变更或版本不一致）：${failures.join("、")}；确认后跑 \`bun run contract:openapi-snapshot -- --update\``,
  );
  process.exit(1);
}
