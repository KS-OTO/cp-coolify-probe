/**
 * 由 `docs/contracts/errors/errors.yaml` 生成 TypeScript 错误目录。
 *
 * 为什么用「手写的最小行解析」而不是 YAML 库：目录文件由本仓库维护、结构固定
 * （顶层标量 + `partitions` + `errors` 两个块序列，条目键固定 4 空格缩进），
 * 生成器必须在**没有 node_modules** 的环境里也能跑（CI 冷启动、离线审计），
 * 因此不引入依赖。`validate.ts` 负责结构合法性，本脚本只负责抽取。
 *
 * 用法：
 * ```bash
 * bun scripts/contract/generate-error-catalog.ts            # 写入生成物
 * bun scripts/contract/generate-error-catalog.ts --check    # 只比对，漂移则退出码 1
 * ```
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

/** 生成物路径（相对仓库根） */
const OUTPUT_PATH = "src/lib/contract/error-catalog.generated.ts";
/** 源文件路径（相对仓库根） */
const SOURCE_PATH = "docs/contracts/errors/errors.yaml";

/** 抽取的诊断字段（其余字段留在 YAML 里，不进代码） */
const WANTED_KEYS = new Set([
  "code",
  "name",
  "owner",
  "httpStatus",
  "retryable",
  "clientSideOnly",
  "messageKey",
  "disposition",
  "alias",
]);

/** 生成物中的单条记录 */
export interface CatalogRecord {
  /** 机器码 `EC-nn` */
  code: string;
  /** 历史符号码 */
  name: string;
  /** 归属分区 */
  owner: string;
  /** 允许的 HTTP 状态 */
  httpStatus: number[];
  /** 是否可原地重试 */
  retryable: boolean;
  /** 端侧文案键（空号为 `""`） */
  messageKey: string;
  /** 处置 */
  disposition: string;
  /** 仅在端侧本地产生：服务端返回即契约违规（`errors.yaml` `conventions.clientSideOnly`） */
  clientSideOnly: boolean;
  /** 符号名别名 */
  alias?: string;
}

/**
 * 去掉行内包裹引号。
 *
 * @param raw - 值的原始文本
 * @returns 归一后的文本
 */
function cleanValue(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

/**
 * 解析 `httpStatus: [400]` / `[400, 409]` / `[]`。
 *
 * @param raw - 数组文本
 * @returns 状态码数组
 */
function parseStatusArray(raw: string): number[] {
  const inner = raw.trim().replace(/^\[/, "").replace(/\]$/, "").trim();
  if (!inner) return [];
  return inner
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isInteger(value));
}

/**
 * 从 YAML 文本抽取错误条目。
 *
 * @param text - `errors.yaml` 全文
 * @returns 按码值升序的记录
 */
export function parseCatalog(text: string): CatalogRecord[] {
  /** 未完成的条目 */
  let current: Partial<CatalogRecord> | null = null;
  /** 已完成的条目 */
  const records: CatalogRecord[] = [];

  const flush = (): void => {
    if (!current) return;
    const { code, name, owner, messageKey, disposition } = current;
    if (code && name && owner && messageKey !== undefined && disposition) {
      records.push({
        code,
        name,
        owner,
        httpStatus: current.httpStatus ?? [],
        retryable: current.retryable ?? false,
        clientSideOnly: current.clientSideOnly ?? false,
        // 空号（reserved）没有文案，保留空串而不是丢弃条目
        messageKey,
        disposition,
        ...(current.alias ? { alias: current.alias } : {}),
      });
    }
    current = null;
  };

  for (const line of text.split(/\r?\n/)) {
    const entryMatch = /^ {2}- code: (EC-\d+)\s*$/.exec(line);
    if (entryMatch?.[1]) {
      flush();
      current = { code: entryMatch[1] };
      continue;
    }
    if (!current) continue;
    const fieldMatch = /^ {4}([A-Za-z][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
    if (!fieldMatch) continue;
    const key = fieldMatch[1] ?? "";
    const rawValue = fieldMatch[2] ?? "";
    if (!WANTED_KEYS.has(key)) continue;
    if (key === "httpStatus") {
      current.httpStatus = parseStatusArray(rawValue);
      continue;
    }
    if (key === "retryable") {
      current.retryable = cleanValue(rawValue) === "true";
      continue;
    }
    if (key === "clientSideOnly") {
      current.clientSideOnly = cleanValue(rawValue) === "true";
      continue;
    }
    const value = cleanValue(rawValue);
    // messageKey 允许空串（空号无文案），其它字段空值视为缺失
    if (!value && key !== "messageKey") continue;
    if (key === "alias") current.alias = value;
    else if (key === "name") current.name = value;
    else if (key === "owner") current.owner = value;
    else if (key === "messageKey") current.messageKey = value;
    else if (key === "disposition") current.disposition = value;
  }
  flush();

  return records.toSorted((a, b) => numericCode(a.code) - numericCode(b.code));
}

/**
 * 码值转数字（`EC-01` → 1，`EC-901` → 901）。
 *
 * @param code - 机器码
 * @returns 数值
 */
export function numericCode(code: string): number {
  return Number(code.slice(3));
}

/**
 * 渲染生成物源码。
 *
 * @param records - 错误条目
 * @returns TypeScript 源码
 */
export function renderModule(records: readonly CatalogRecord[]): string {
  const lines = records.map((record) => {
    const alias = record.alias ? `, alias: ${JSON.stringify(record.alias)}` : "";
    const clientSideOnly = `, clientSideOnly: ${record.clientSideOnly}`;
    return `  ${JSON.stringify(record.code)}: { code: ${JSON.stringify(record.code)}, name: ${JSON.stringify(record.name)}, owner: ${JSON.stringify(record.owner)}, httpStatus: [${record.httpStatus.join(", ")}], retryable: ${record.retryable}, messageKey: ${JSON.stringify(record.messageKey)}, disposition: ${JSON.stringify(record.disposition)}${clientSideOnly}${alias} },`;
  });
  return `/**
 * 错误目录生成物 —— 请勿手改。
 *
 * 由 \`scripts/contract/generate-error-catalog.ts\` 从
 * \`docs/contracts/errors/errors.yaml\` 生成；改目录请改 YAML 后重跑：
 * \`bun scripts/contract/generate-error-catalog.ts\`。
 *
 * 共 ${records.length} 条（含空号 reserved 与 draft，运行期是否可用由 disposition 决定）。
 */
/* eslint-disable max-lines -- 生成物：全量错误目录条目逐行展开，人为折叠会破坏逐字比对 */
import type { ErrorCatalogEntry } from "./envelope";

/** 错误目录（键 = \`EC-nn\` 机器码） */
export const ERROR_CATALOG: Readonly<Record<string, ErrorCatalogEntry>> = {
${lines.join("\n")}
};

/** 目录条目总数（契约测试断言用） */
export const ERROR_CATALOG_SIZE = ${records.length};
`;
}

/**
 * 脚本入口。
 *
 * @returns 进程退出码（0 成功，1 漂移或缺失）
 */
function main(): number {
  const root = resolve(import.meta.dir, "../..");
  const source = readFileSync(resolve(root, SOURCE_PATH), "utf8");
  const records = parseCatalog(source);
  const rendered = renderModule(records);
  const outputPath = resolve(root, OUTPUT_PATH);
  const checkMode = process.argv.includes("--check");

  if (checkMode) {
    let existing = "";
    try {
      existing = readFileSync(outputPath, "utf8");
    } catch {
      console.error(
        `✖ 生成物缺失：${OUTPUT_PATH}（运行 bun scripts/contract/generate-error-catalog.ts）`,
      );
      return 1;
    }
    if (existing !== rendered) {
      console.error(`✖ 生成物与 ${SOURCE_PATH} 不一致，请重新生成`);
      return 1;
    }
    console.log(`✓ 错误目录生成物一致（${OUTPUT_PATH}，${records.length} 条）`);
    return 0;
  }

  writeFileSync(outputPath, rendered, "utf8");
  console.log(`✓ 已生成 ${OUTPUT_PATH}（${records.length} 条）`);
  return 0;
}

if (import.meta.main) {
  process.exit(main());
}
