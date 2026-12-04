/**
 * 契约信封 schema 的测试专用校验器（JSON Schema 子集，递归关键字层）。
 *
 * 从 `envelope-schema.test.ts` 抽出：校验器只服务契约测试，不进入生产包；
 * 文件名遵循项目「测试基建豁免」约定（check-tests / 覆盖率门禁均跳过）。
 * 文档加载与 `$ref` 原语见 `./schema/test-utils.ts`。
 *
 * 支持关键字：`type`/`const`/`enum`/`allOf`/`anyOf`/`oneOf`/`if`/`then`/`else`/
 * `not`/`minItems`/`maxItems`/`items`/`minLength`/`maxLength`/`pattern`/
 * `minimum`/`maximum`/`required`/`properties`/`additionalProperties`/
 * `dependentSchemas` 与本地/跨文件 `$ref`。
 */
import {
  asStringList,
  DOCUMENTS,
  ENVELOPE_DOC,
  matchesType,
  resolveRef,
  type ResolvedSchema,
  type Schema,
} from "./schema/test-utils";

/**
 * 校验一个值是否满足 schema。
 *
 * @param schema - 待校验 schema
 * @param docPath - schema 所在文档
 * @param value - 待校验值
 * @param path - 报错定位（如 `$.data.fields[0].field`）
 * @returns 违规描述列表；空数组表示通过
 */
function collectErrors(schema: Schema, docPath: string, value: unknown, path: string): string[] {
  const errors: string[] = [];
  checkNode(resolveRef({ schema, docPath }), value, path, errors);
  return errors;
}

/**
 * 校验是否通过（用于 `anyOf`/`if`/`not` 等分支判定）。
 *
 * @param schema - 分支 schema
 * @param docPath - 文档路径
 * @param value - 待校验值
 * @returns 是否通过
 */
function passes(schema: unknown, docPath: string, value: unknown): boolean {
  if (!schema || typeof schema !== "object") return true;
  return collectErrors(schema as Schema, docPath, value, "").length === 0;
}

/**
 * 校验 `type`/`const`/`enum`。
 *
 * @param schema - 当前节点
 * @param value - 待校验值
 * @param path - 报错定位
 * @param errors - 收集器
 * @returns false 表示类型/常量前置失败，调用方应停止深入
 */
function checkBasicKeywords(
  schema: Schema,
  value: unknown,
  path: string,
  errors: string[],
): boolean {
  const expected = asStringList(schema.type);
  if (expected.length > 0 && !expected.some((type) => matchesType(type, value))) {
    errors.push(`${path}: 类型应为 ${expected.join("|")}`);
    return false;
  }
  if ("const" in schema && value !== schema.const) {
    errors.push(`${path}: 期望常量 ${JSON.stringify(schema.const)}`);
    return false;
  }
  const allowed = Array.isArray(schema.enum) ? schema.enum : null;
  if (allowed && !allowed.includes(value)) {
    errors.push(`${path}: 不在枚举 ${JSON.stringify(allowed)} 内`);
  }
  return true;
}

/**
 * 按运行期值类型分派结构校验。
 *
 * @param schema - 当前节点
 * @param docPath - 文档路径
 * @param value - 待校验值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkTypedValue(
  schema: Schema,
  docPath: string,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (Array.isArray(value)) checkArray(schema, docPath, value, path, errors);
  else if (typeof value === "string") checkString(schema, value, path, errors);
  else if (typeof value === "number") checkNumber(schema, value, path, errors);
  else if (value && typeof value === "object") {
    checkObject(schema, docPath, value as Record<string, unknown>, path, errors);
  }
}

/**
 * 递归校验 `type`/`const`/`enum` 与结构关键字。
 *
 * @param target - 已解析的节点
 * @param value - 待校验值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkNode(target: ResolvedSchema, value: unknown, path: string, errors: string[]): void {
  const { schema, docPath } = resolveRef(target);
  if (!checkBasicKeywords(schema, value, path, errors)) return;
  checkLogicalKeywords(schema, docPath, value, path, errors);
  checkConditionals(schema, docPath, value, path, errors);
  checkTypedValue(schema, docPath, value, path, errors);
}

/**
 * 校验 `allOf`/`anyOf`/`oneOf`。
 *
 * @param schema - 当前节点
 * @param docPath - 文档路径
 * @param value - 待校验值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkLogicalKeywords(
  schema: Schema,
  docPath: string,
  value: unknown,
  path: string,
  errors: string[],
): void {
  for (const branch of Array.isArray(schema.allOf) ? schema.allOf : []) {
    checkNode({ schema: branch as Schema, docPath }, value, path, errors);
  }
  const anyOf = Array.isArray(schema.anyOf) ? schema.anyOf : [];
  if (anyOf.length > 0 && !anyOf.some((branch) => passes(branch, docPath, value))) {
    errors.push(`${path}: 不满足 anyOf`);
  }
  const oneOf = Array.isArray(schema.oneOf) ? schema.oneOf : [];
  if (oneOf.length > 0) {
    const hits = oneOf.filter((branch) => passes(branch, docPath, value)).length;
    if (hits !== 1) errors.push(`${path}: oneOf 命中 ${hits} 个分支（要求恰好 1 个）`);
  }
}

/**
 * 校验 `if`/`then`/`else` 与 `not`。
 *
 * @param schema - 当前节点
 * @param docPath - 文档路径
 * @param value - 待校验值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkConditionals(
  schema: Schema,
  docPath: string,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (schema.not !== undefined && passes(schema.not, docPath, value)) {
    errors.push(`${path}: 命中了禁止形态（not）`);
  }
  const condition = schema.if;
  if (!condition) return;
  const branch = passes(condition, docPath, value) ? schema.then : schema.else;
  if (branch) checkNode({ schema: branch as Schema, docPath }, value, path, errors);
}

/**
 * 校验数组的长度与元素。
 *
 * @param schema - 当前节点
 * @param docPath - 文档路径
 * @param value - 数组值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkArray(
  schema: Schema,
  docPath: string,
  value: unknown[],
  path: string,
  errors: string[],
): void {
  if (typeof schema.minItems === "number" && value.length < schema.minItems) {
    errors.push(`${path}: 元素少于 ${schema.minItems}`);
  }
  if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
    errors.push(`${path}: 元素多于 ${schema.maxItems}`);
  }
  if (schema.items && typeof schema.items === "object") {
    const items = schema.items as Schema;
    value.forEach((item, index) => {
      checkNode({ schema: items, docPath }, item, `${path}[${index}]`, errors);
    });
  }
}

/**
 * 校验字符串的长度与正则。
 *
 * @param schema - 当前节点
 * @param value - 字符串值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkString(schema: Schema, value: string, path: string, errors: string[]): void {
  if (typeof schema.minLength === "number" && value.length < schema.minLength) {
    errors.push(`${path}: 长度小于 ${schema.minLength}`);
  }
  if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
    errors.push(`${path}: 长度大于 ${schema.maxLength}`);
  }
  if (typeof schema.pattern === "string" && !new RegExp(schema.pattern).test(value)) {
    errors.push(`${path}: 不匹配 /${schema.pattern}/（实际 ${JSON.stringify(value)}）`);
  }
}

/**
 * 校验数值边界。
 *
 * @param schema - 当前节点
 * @param value - 数值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkNumber(schema: Schema, value: number, path: string, errors: string[]): void {
  if (typeof schema.minimum === "number" && value < schema.minimum) {
    errors.push(`${path}: 小于最小值 ${schema.minimum}`);
  }
  if (typeof schema.maximum === "number" && value > schema.maximum) {
    errors.push(`${path}: 大于最大值 ${schema.maximum}`);
  }
}

/**
 * 校验对象的必填、属性、额外键与 `dependentSchemas`。
 *
 * @param schema - 当前节点
 * @param docPath - 文档路径
 * @param value - 对象值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkRequired(
  schema: Schema,
  value: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  for (const key of asStringList(schema.required)) {
    if (!(key in value)) errors.push(`${path}.${key}: 必填缺失`);
  }
}

/**
 * 校验 `additionalProperties: false` 的额外键。
 *
 * @param schema - 当前节点
 * @param value - 对象值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkAdditionalProperties(
  schema: Schema,
  value: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  if (schema.additionalProperties !== false) return;
  const properties = (schema.properties ?? {}) as Record<string, Schema>;
  for (const key of Object.keys(value)) {
    if (!(key in properties)) errors.push(`${path}.${key}: 不允许的额外字段`);
  }
}

/**
 * 校验对象的必填、属性、额外键与 `dependentSchemas`。
 *
 * @param schema - 当前节点
 * @param docPath - 文档路径
 * @param value - 对象值
 * @param path - 报错定位
 * @param errors - 收集器
 */
function checkObject(
  schema: Schema,
  docPath: string,
  value: Record<string, unknown>,
  path: string,
  errors: string[],
): void {
  checkRequired(schema, value, path, errors);
  const properties = (schema.properties ?? {}) as Record<string, Schema>;
  for (const [key, child] of Object.entries(properties)) {
    if (key in value) checkNode({ schema: child, docPath }, value[key], `${path}.${key}`, errors);
  }
  checkAdditionalProperties(schema, value, path, errors);
  const dependent = (schema.dependentSchemas ?? {}) as Record<string, Schema>;
  for (const [key, sub] of Object.entries(dependent)) {
    if (key in value) checkNode({ schema: sub, docPath }, value, path, errors);
  }
}

/**
 * 用信封 schema 校验任意值。
 *
 * @param value - 待校验值
 * @returns 违规描述；空数组表示通过
 */
export function checkEnvelope(value: unknown): string[] {
  const root = DOCUMENTS.get(ENVELOPE_DOC);
  if (!root) throw new Error(`未加载 ${ENVELOPE_DOC}`);
  return collectErrors(root, ENVELOPE_DOC, value, "$");
}
