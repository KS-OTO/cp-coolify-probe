/**
 * 契约信封 schema 测试基建：文档加载与 `$ref`/类型原语。
 *
 * 与 `../test-utils.ts`（递归关键字校验）拆分以保持单文件复杂度在门禁内；
 * 两个文件均为测试基建（check-tests / 覆盖率门禁豁免），不进入生产包。
 */
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";

/** 校验器使用的 schema 子集（JSON Schema 文档的弱类型视图） */
export type Schema = Record<string, unknown>;

/** 已解析的 schema 节点与其所在文档（`$ref` 跨文件解析需要） */
export interface ResolvedSchema {
  /** 节点本身 */
  schema: Schema;
  /** 节点所在文档（相对 `docs/contracts/schema` 的 posix 路径） */
  docPath: string;
}

/** 契约 schema 根目录 */
const SCHEMA_ROOT = join(import.meta.dir, "..", "..", "..", "..", "docs", "contracts", "schema");

/** 信封 schema 的文档路径 */
export const ENVELOPE_DOC = "envelope.schema.json";

/**
 * 读取并解析一份 schema 文档。
 *
 * @param relativePath - 相对 `docs/contracts/schema` 的路径
 * @returns 解析后的 JSON
 */
function readSchema(relativePath: string): Schema {
  return JSON.parse(readFileSync(join(SCHEMA_ROOT, relativePath), "utf8")) as Schema;
}

/** 校验器可解析的全部文档（新增 `$ref` 目标时在此登记） */
export const DOCUMENTS = new Map<string, Schema>([
  [ENVELOPE_DOC, readSchema(ENVELOPE_DOC)],
  ["defs/id.json", readSchema("defs/id.json")],
  ["defs/time.json", readSchema("defs/time.json")],
]);

/**
 * 读取字符串数组关键字（`type`/`required` 允许标量或数组的写法）。
 *
 * @param raw - 关键字原始值
 * @returns 字符串数组
 */
export function asStringList(raw: unknown): string[] {
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === "string");
  return [];
}

/** JSON Schema `type` → 运行期判定（静态查表，避免长 switch） */
const TYPE_CHECKS: Readonly<Record<string, (value: unknown) => boolean>> = {
  null: (value) => value === null,
  string: (value) => typeof value === "string",
  number: (value) => typeof value === "number" && Number.isFinite(value),
  integer: (value) => Number.isInteger(value),
  boolean: (value) => typeof value === "boolean",
  object: (value) => typeof value === "object" && value !== null && !Array.isArray(value),
  array: (value) => Array.isArray(value),
};

/**
 * 判断值是否符合单个 JSON Schema `type`。
 *
 * @param type - 类型名
 * @param value - 待校验值
 * @returns 是否符合；未知类型按 JSON Schema 语义放行
 */
export function matchesType(type: string, value: unknown): boolean {
  return TYPE_CHECKS[type]?.(value) ?? true;
}

/**
 * 解析 JSON Pointer（支持 `~1`/`~0` 转义）。
 *
 * @param root - 文档根
 * @param pointer - `#` 之后的片段（空串表示根）
 * @returns 命中的节点；越界返回 null
 */
function resolvePointer(root: Schema, pointer: string): Schema | null {
  let node: unknown = root;
  for (const rawToken of pointer.split("/").slice(1)) {
    const token = rawToken.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!node || typeof node !== "object") return null;
    node = (node as Record<string, unknown>)[token];
  }
  return node && typeof node === "object" ? (node as Schema) : null;
}

/**
 * 解析 `$ref`（本地 `#/$defs/*` 与相对文件 `defs/id.json#/$defs/*`）。
 *
 * @param target - 可能带 `$ref` 的节点
 * @returns 去掉 `$ref` 后的节点与文档
 */
export function resolveRef(target: ResolvedSchema): ResolvedSchema {
  const ref = target.schema.$ref;
  if (typeof ref !== "string") return target;
  const [filePart = "", pointer = ""] = ref.split("#");
  const docPath = filePart
    ? posix.normalize(posix.join(posix.dirname(target.docPath), filePart))
    : target.docPath;
  const root = DOCUMENTS.get(docPath);
  const resolved = root ? resolvePointer(root, pointer) : null;
  if (!resolved) throw new Error(`无法解析 $ref ${ref}（来自 ${target.docPath}）`);
  return { schema: resolved, docPath };
}
