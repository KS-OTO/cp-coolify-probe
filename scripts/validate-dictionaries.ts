/**
 * intlayer 字典一致性校验器（v2）
 *
 * 1. 扫描 `src/**\/*.content.{ts,tsx}`：每个文件必须含 `export default` 与
 *    `key:`，且 key 全库唯一。
 * 2. 读取 `.intlayer/dictionary/*.json` 构建产物：每字典每 locale 递归收集
 *    leaf key 路径，跨 locale 奇偶比较，缺失/多余报错（退出码 1）。
 * 3. 白名单漂移：`intlayer.config.ts` 的 locales 与
 *    `src/lib/i18n/locales.ts` 的 `APP_LOCALES` 一致性。
 * 4. 保留 t() 三语键存在检查（构建前快速失败）。
 *
 * 运行时机：`bun run intlayer:build` 之后。配套命令：`bun run i18n:validate`。
 */

import { readFile, readdir } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

import { asRecord } from "@/lib/json";

import intlayerConfig from "../intlayer.config";
import { APP_LOCALES } from "../src/lib/i18n/locales";

/** 仓库根目录。 */
const REPO_ROOT = resolve(import.meta.dir, "..");

/** 内容文件扫描根目录（src 下递归）。 */
const CONTENT_ROOT = join(REPO_ROOT, "src");

/** intlayer 构建产物目录。 */
const DICTIONARY_DIR = join(REPO_ROOT, ".intlayer", "dictionary");

/** 内容文件匹配模式。 */
const CONTENT_PATTERN = "**/*.content.{ts,tsx}";

/** 应用支持的语言白名单（由 intlayer.config.ts 推导，单一事实源）。 */
const SUPPORTED_LOCALES: readonly string[] = intlayerConfig.internationalization?.locales ?? [
  "zh-CN",
];

/**
 * 路径守卫：断言解析结果位于 baseDir 内（防路径逃逸）。
 *
 * 输入源为目录常量与 glob/readdir 结果的纵深防御——扫描器（SAST）标记的
 * file-inclusion 面由此收敛为零：任何越界路径直接抛错而非读取。
 */
function assertWithin(baseDir: string, relative: string): string {
  const resolved = resolve(baseDir, relative);
  const normalizedBase = resolve(baseDir);
  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + sep)) {
    throw new Error(`路径越界：${relative} 解析至 ${resolved}，超出 ${normalizedBase}`);
  }
  return resolved;
}

/** 扫描目录下所有 `*.content.{ts,tsx}` 文件，返回相对 dir 的路径数组（已排序）。 */
export async function scanContentFiles(dir: string): Promise<string[]> {
  const results: string[] = [];
  try {
    const glob = new Bun.Glob(CONTENT_PATTERN);
    for await (const relativePath of glob.scan({ cwd: dir, followSymlinks: false })) {
      results.push(relativePath.split(sep).join("/"));
    }
  } catch {
    // 目录不存在时返回空数组
  }
  return results;
}

/** 校验源码结构：必须含 `export default` 与 `key: "..."`；返回违规描述列表。 */
export function checkSourceStructure(source: string): string[] {
  const issues: string[] = [];
  if (!/\bexport\s+default\b/.test(source)) {
    issues.push("缺少 `export default`（内容声明必须为 `export default { key, content }`）");
  }
  if (!/\bkey\s*:\s*["'][^"']+["']/.test(source)) {
    issues.push('缺少 `key: "..."` 声明（kebab-case 且全库唯一）');
  }
  return issues;
}

/** 从源码中提取字典 key 值；未找到返回 null。 */
export function extractDictionaryKey(source: string): string | null {
  // 锚定行首缩进后的顶层 key（content 声明结构为 { key: "...", content: ... }，
  // 翻译值内部的 key 字段若带缩进也可能误中——但顶层 key 恒为文件首个行首 key）
  const match = /^\s*key\s*:\s*["']([^"']+)["']/m.exec(source);
  return match?.[1] ?? null;
}

/** 跳过字符串字面量（含转义），返回闭合引号后的下标。 */
function skipString(source: string, start: number): number {
  const quote = source[start]!;
  let i = start + 1;
  const n = source.length;
  while (i < n) {
    if (source[i] === "\\") {
      i += 2;
      continue;
    }
    if (source[i] === quote) return i + 1;
    i++;
  }
  return n;
}

/** 跳过行注释或块注释，返回注释结束后的下标。 */
function skipComment(source: string, start: number): number {
  const n = source.length;
  if (source[start + 1] === "/") {
    let i = start;
    while (i < n && source[i] !== "\n") i++;
    return i;
  }
  const end = source.indexOf("*/", start + 2);
  return end < 0 ? n : end + 2;
}

/** 若 i 处是字符串字面量或注释起点，返回跳过后的下标；否则原样返回 i。 */
function skipStringOrComment(source: string, i: number): number {
  const ch = source[i]!;
  if (ch === '"' || ch === "'" || ch === "`") return skipString(source, i);
  if (ch === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
    return skipComment(source, i);
  }
  return i;
}

/** 查找与 start 处 `{` 匹配的右花括号下标（跳过字符串与注释）；未找到返回 -1。 */
function findMatchingBrace(source: string, start: number): number {
  let depth = 0;
  let i = start;
  const n = source.length;
  while (i < n) {
    const next = skipStringOrComment(source, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (source[i] === "{") {
      depth++;
    } else if (source[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

/** 尝试从 i 处（`t` 字符）解析 `t({ ... })` 对象字面量；命中返回对象字面量起止下标，否则返回 null。 */
function matchTObject(source: string, i: number): { start: number; end: number } | null {
  const n = source.length;
  const prev = source[i - 1];
  if (prev && /[\w$]/.test(prev)) return null;
  let j = i + 1;
  while (j < n && /\s/.test(source[j]!)) j++;
  // t 后必须紧跟 ( 才视为函数调用
  if (source[j] !== "(") return null;
  j++;
  while (j < n && /\s/.test(source[j]!)) j++;
  if (source[j] !== "{") return null;
  const end = findMatchingBrace(source, j);
  if (end <= j) return null;
  return { start: j, end };
}

/** 定位源码中所有 `t({ ... })` 调用的对象字面量切片（词法感知，跳过字符串/注释）。 */
function findTObjectSlices(source: string): string[] {
  const slices: string[] = [];
  const n = source.length;
  let i = 0;
  while (i < n) {
    const next = skipStringOrComment(source, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (source[i] === "t") {
      const match = matchTObject(source, i);
      if (match) {
        slices.push(source.slice(match.start, match.end + 1));
        i = match.end + 1;
        continue;
      }
    }
    i++;
  }
  return slices;
}

/** 跳过引号字符串；第 1 层且为 `"key":` 形态时收集键名。返回闭合引号后的下标。 */
function collectQuotedKey(source: string, keys: string[], i: number, depth: number): number {
  const end = skipString(source, i);
  if (depth !== 1) return end;
  const n = source.length;
  let j = end;
  while (j < n && /\s/.test(source[j]!)) j++;
  if (source[j] === ":") keys.push(source.slice(i + 1, end - 1));
  return end;
}

/** 解析第 1 层的标识符属性键 `key:`；命中时收集键名。返回标识符结束下标。 */
function collectIdentifierKey(source: string, keys: string[], i: number): number {
  const n = source.length;
  let j = i + 1;
  while (j < n && /[\w$]/.test(source[j]!)) j++;
  let k = j;
  while (k < n && /\s/.test(source[k]!)) k++;
  if (source[k] === ":") keys.push(source.slice(i, j));
  return j;
}

/** 提取对象字面量第一层属性键（词法感知：仅字符串/标识符后紧跟 `:` 且 depth 为 1）。 */
function extractObjectKeys(source: string): string[] {
  const keys: string[] = [];
  const n = source.length;
  let depth = 0;
  let i = 0;
  while (i < n) {
    const ch = source[i]!;
    if (ch === '"' || ch === "'") {
      i = collectQuotedKey(source, keys, i, depth);
      continue;
    }
    const next = skipStringOrComment(source, i);
    if (next !== i) {
      i = next;
      continue;
    }
    if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 1 && /[A-Za-z_$]/.test(ch)) {
      i = collectIdentifierKey(source, keys, i);
      continue;
    }
    i++;
  }
  return keys;
}

/** 校验每个 t() 调用的三语键完备性（第一层属性键必须恰好覆盖 zh-CN / zh-HK / en）。 */
export function checkTLocaleParity(source: string): string[] {
  const issues: string[] = [];
  for (const slice of findTObjectSlices(source)) {
    const declared = new Set(extractObjectKeys(slice));
    const missing = SUPPORTED_LOCALES.filter((locale) => !declared.has(locale));
    const extra = Array.from(declared).filter((locale) => !SUPPORTED_LOCALES.includes(locale));
    if (missing.length === 0 && extra.length === 0) continue;
    const parts = [
      ...missing.map((locale) => `缺失 ${locale}`),
      ...extra.map((locale) => `多余 ${locale}`),
    ];
    issues.push(`t() 调用 locale 键不完整（${parts.join("、")}）`);
  }
  return issues;
}

/** 递归收集对象中的 leaf key 路径（嵌套路径用 `.` 连接），返回排序数组。 */
export function collectLeafKeys(node: unknown, prefix = ""): string[] {
  const results: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const record = asRecord(value);
      const entries = Object.entries(record);
      if (entries.length === 0) {
        results.push(path);
        return;
      }
      for (const [key, child] of entries) {
        walk(child, path ? `${path}.${key}` : key);
      }
      return;
    }
    results.push(path);
  };
  walk(node, prefix);
  return results.toSorted();
}

/** 比较两组 leaf key 路径，返回相对基准的缺失/多余项。 */
export function compareLeafSets(
  baseline: readonly string[],
  candidate: readonly string[],
): { missing: string[]; extra: string[] } {
  const baselineSet = new Set(baseline);
  const candidateSet = new Set(candidate);
  return {
    missing: baseline.filter((key) => !candidateSet.has(key)),
    extra: candidate.filter((key) => !baselineSet.has(key)),
  };
}

/** 校验 translation 映射的跨 locale 奇偶一致性（以首个 locale 为基准）。 */
export function compareLocaleParity(
  translation: Record<string, unknown>,
): Array<{ locale: string; missing: string[]; extra: string[] }> {
  const locales = Object.keys(translation);
  const first = locales[0];
  if (!first) return [];
  const baseline = collectLeafKeys(translation[first] ?? {});
  const issues: Array<{ locale: string; missing: string[]; extra: string[] }> = [];
  for (const locale of locales.slice(1)) {
    const candidate = collectLeafKeys(translation[locale] ?? {});
    const { missing, extra } = compareLeafSets(baseline, candidate);
    if (missing.length > 0 || extra.length > 0) {
      issues.push({ locale, missing, extra });
    }
  }
  return issues;
}

/**
 * 读取构建产物目录中的所有字典 JSON。
 * 产物结构：`{ key, content: { nodeType: "translation", translation: { [locale]: {...} } } }`；
 * 仅收集 translation 节点；目录不存在时返回空数组。
 */
export async function loadDictionaries(
  dir: string,
): Promise<Array<{ file: string; key: string; translation: Record<string, unknown> }>> {
  const dictionaries: Array<{ file: string; key: string; translation: Record<string, unknown> }> =
    [];
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return dictionaries;
  }
  for (const entry of entries.toSorted()) {
    if (!entry.endsWith(".json")) continue;
    let parsed: { key?: unknown; content?: { nodeType?: unknown; translation?: unknown } };
    try {
      parsed = asRecord<{
        key?: unknown;
        content?: { nodeType?: unknown; translation?: unknown };
      }>(JSON.parse(await readFile(assertWithin(dir, entry), "utf-8")));
    } catch {
      // 产物损坏/中断写入时跳过（intlayer build 失败会在更早阶段暴露）
      continue;
    }
    const translation = parsed.content?.translation;
    if (translation !== null && typeof translation === "object" && !Array.isArray(translation)) {
      dictionaries.push({
        file: entry,
        key: typeof parsed.key === "string" ? parsed.key : entry,
        translation: asRecord(translation),
      });
    }
  }
  return dictionaries;
}

/** 扫描目录下全部内容文件并逐文件校验（结构 + t() 三语 + key 唯一性）。 */
export async function validateContentFiles(rootDir: string): Promise<string[]> {
  const issues: string[] = [];
  const files = (await scanContentFiles(rootDir)).toSorted();
  const keyOwner = new Map<string, string>();
  for (const rel of files) {
    const source = await readFile(assertWithin(rootDir, rel), "utf-8");
    for (const message of checkSourceStructure(source)) {
      issues.push(`${rel}：${message}`);
    }
    const key = extractDictionaryKey(source);
    if (key !== null) {
      const owner = keyOwner.get(key);
      if (owner !== undefined) {
        issues.push(`字典 key \`${key}\` 重复：${owner} 与 ${rel}`);
      } else {
        keyOwner.set(key, rel);
      }
    }
    for (const message of checkTLocaleParity(source)) {
      issues.push(`${rel}：${message}`);
    }
  }
  return issues;
}

/** 校验构建产物的 locale 集合与跨 locale 奇偶一致性。 */
export async function validateDictionaryArtifacts(
  dir: string,
  expectedLocales: readonly string[],
): Promise<string[]> {
  const issues: string[] = [];
  const expectedSet = new Set(expectedLocales);
  const dictionaries = await loadDictionaries(dir);
  for (const dictionary of dictionaries) {
    const actualLocales = Object.keys(dictionary.translation);
    const missingLocales = expectedLocales.filter((locale) => !actualLocales.includes(locale));
    const extraLocales = actualLocales.filter((locale) => !expectedSet.has(locale));
    if (missingLocales.length > 0) {
      issues.push(
        `字典 \`${dictionary.key}\`（${dictionary.file}）缺少语言：${missingLocales.join("、")}`,
      );
    }
    if (extraLocales.length > 0) {
      issues.push(
        `字典 \`${dictionary.key}\`（${dictionary.file}）含未声明语言：${extraLocales.join("、")}`,
      );
    }
    for (const diff of compareLocaleParity(dictionary.translation)) {
      const parts = [
        ...diff.missing.map((key) => `缺失 ${key}`),
        ...diff.extra.map((key) => `多余 ${key}`),
      ];
      issues.push(
        `字典 \`${dictionary.key}\`（${dictionary.file}）locale \`${diff.locale}\` 与基准不一致：${parts.join("、")}`,
      );
    }
  }
  return issues;
}

/** 校验 intlayer.config.ts 与 APP_LOCALES 的白名单漂移。 */
export function checkLocalesDrift(
  configLocales: readonly string[],
  appLocales: readonly string[],
): string[] {
  const issues: string[] = [];
  const configSet = new Set(configLocales);
  const appSet = new Set(appLocales);
  const appOnly = appLocales.filter((locale) => !configSet.has(locale));
  const configOnly = configLocales.filter((locale) => !appSet.has(locale));
  if (appOnly.length > 0) {
    issues.push(`APP_LOCALES 多出 intlayer.config.ts 未声明的语言：${appOnly.join("、")}`);
  }
  if (configOnly.length > 0) {
    issues.push(`intlayer.config.ts 声明了 APP_LOCALES 没有的语言：${configOnly.join("、")}`);
  }
  return issues;
}

/** 校验声明 key ↔ 构建产物 key 双向覆盖；返回问题列表。 */
async function checkDeclaredVsBuilt(): Promise<string[]> {
  const issues: string[] = [];
  const declaredKeys = new Set<string>();
  for (const rel of await scanContentFiles(CONTENT_ROOT)) {
    const key = extractDictionaryKey(await readFile(assertWithin(CONTENT_ROOT, rel), "utf-8"));
    if (key !== null) declaredKeys.add(key);
  }
  const builtKeys = new Set<string>();
  for (const dictionary of await loadDictionaries(DICTIONARY_DIR)) {
    builtKeys.add(dictionary.key);
  }
  for (const key of declaredKeys) {
    if (!builtKeys.has(key)) {
      issues.push(`字典 \`${key}\` 未找到构建产物，请先运行 \`bun run intlayer:build\``);
    }
  }
  for (const key of builtKeys) {
    if (!declaredKeys.has(key)) {
      issues.push(`构建产物中出现了内容文件未声明的 key \`${key}\``);
    }
  }
  return issues;
}

/**
 * 主流程：结构 → key 唯一 → t() 三语 → 产物奇偶 → 白名单漂移 → 报告。
 * 退出码：0 全部通过；1 存在任一问题。
 */
async function main(): Promise<void> {
  console.log("🔍 校验 intlayer 字典（v2）...\n");
  const issues: string[] = [];

  // 1. 内容文件：结构 + t() 三语 + key 唯一
  const contentIssues = await validateContentFiles(CONTENT_ROOT);
  issues.push(...contentIssues);
  console.log(
    `📦 内容文件：${contentIssues.length === 0 ? "全部通过" : `发现 ${contentIssues.length} 个问题`}`,
  );

  // 2. 声明 key ↔ 构建产物交叉校验 + 产物奇偶
  const appLocales = [...APP_LOCALES];
  console.log(`\n🗂️  构建产物目录：${DICTIONARY_DIR}`);
  issues.push(...(await checkDeclaredVsBuilt()));
  issues.push(...(await validateDictionaryArtifacts(DICTIONARY_DIR, appLocales)));

  // 3. 白名单漂移
  const configLocales = [...(intlayerConfig.internationalization?.locales ?? [])];
  console.log(
    `\n🌐 语言白名单：intlayer.config.ts [${configLocales.join(", ")}] vs APP_LOCALES [${appLocales.join(", ")}]`,
  );
  issues.push(...checkLocalesDrift(configLocales, appLocales));

  // 4. 报告与退出码
  if (issues.length === 0) {
    console.log("\n🎉 所有校验通过：结构、key 唯一、t() 三语、产物奇偶、白名单漂移");
    process.exit(0);
  }
  console.log(`\n❌ 发现 ${issues.length} 个问题：\n`);
  for (const message of issues) {
    console.log(`   - ${message}`);
  }
  console.log(
    "\n💡 提示：内容声明须为 `export default { key, content } satisfies Dictionary`，三语 key 完全一致；产物校验前先 `bun run intlayer:build`。",
  );
  process.exit(1);
}

// 直接执行时运行主流程；被测试 import 时仅暴露纯函数，避免副作用
if (import.meta.main) {
  await main();
}
