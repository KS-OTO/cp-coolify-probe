/**
 * App REST（/api/v1）示例生成：给每个 operation 的成功响应（和 JSON 请求体）补 `examples`。
 *
 * 对应 `docs/audit/api-docs-review-2026-11-22.md` §5 #2（读写操作的请求/响应示例）
 * 与 §5 #9（`.meta({ examples })`，每个写操作 1 组）：
 * - 示例**由响应/请求 schema 推导**，schema 一改示例自动跟随，不会与实现漂移；
 * - 演示 ID 固定为 `acc_demo01` / `dev_demo01` / `pol_demo01` / `ent_demo01` 等，
 *   端侧可直接对照字段含义，不会误以为是真实数据；
 * - `204`/`304` 等无内容响应无法携带示例，按契约留空；
 * - multipart（规则文件上传）没有 JSON 实例，示例由字段 `description` 说明。
 *
 * 仅作用于 App spec（`generateAppSpec`），管理面 CP 快照不受影响。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { jsonArray, jsonObject } from "@/lib/json";

/** 生成产物里的任意 JSON 片段 */
type Json = Record<string, unknown>;

/** 演示 ID（按属性名匹配；其余 `*Id` 走兜底规则） */
const DEMO_IDS: Readonly<Record<string, string>> = {
  accountId: "acc_demo01",
  deviceId: "dev_demo01",
  policyId: "pol_demo01",
  entryId: "ent_demo01",
  id: "demo01",
  userId: "usr_demo01",
  bundleId: "bdl_demo01",
  ruleId: "rule_demo01",
  snapshotId: "snap_demo01",
  parentId: "pol_demo01",
  sourceId: "ent_demo01",
  clientFeedbackId: "0193f0aa-7c1e-7a2b-8c3d-0000000000fe",
  requestId: "0193f0aa-7c1e-7a2b-8c3d-0000000000aa",
  traceId: "0193f0aa7c1e7a2b8c3d0000000000aa",
};

/** 演示字符串（按属性名匹配） */
const DEMO_STRINGS: Readonly<Record<string, string>> = {
  pattern: "example.com",
  domain: "example.com",
  host: "example.com",
  email: "demo@example.com",
  name: "Demo policy",
  value: "dst_demo01",
  token: "dst_demo01",
  deviceToken: "dst_demo01",
  cursor: "cursor_demo01",
  nextCursor: "cursor_demo02",
  message: "ok",
  messageKey: "error.rateLimited",
  etag: 'W/"rev-7"',
  resumeCode: "resume_demo01",
  signature: "demo-signature",
  nonce: "demo-nonce-0001",
};

/** 按 `format` 给出的字符串样例 */
const FORMAT_SAMPLES: Readonly<Record<string, string>> = {
  "date-time": "2026-11-22T10:00:00.000Z",
  date: "2026-11-22",
  uuid: "0193f0aa-7c1e-7a2b-8c3d-000000000001",
  uri: "https://example.com/demo",
  url: "https://example.com/demo",
  byte: "ZGVtby1wYXlsb2Fk",
};

/** 按 `pattern` 里的定长片段给出的字符串样例 */
const PATTERN_SAMPLES: readonly (readonly [string, string])[] = [
  ["{64}", "0".repeat(64)],
  ["{32}", "0".repeat(32)],
];

/** HTTP method 名（`paths.*` 下的操作键），用于过滤 `parameters`/`servers` 等兄弟字段 */
const HTTP_METHODS: Readonly<Record<string, true>> = {
  get: true,
  post: true,
  put: true,
  patch: true,
  delete: true,
};

/** 无内容的成功响应（不能带示例） */
const EMPTY_STATUSES: Readonly<Record<string, true>> = { "204": true, "304": true };

/** 示例最大嵌套深度（防止大 schema 生成巨量示例） */
const MAX_DEPTH = 4;

/** 生成示例时携带的上下文 */
interface ExampleContext {
  readonly schemas: Readonly<Record<string, unknown>>;
  readonly depth: number;
}

/**
 * 解析 `$ref`（仅支持本地 `#/components/schemas/*`）。
 *
 * @param schema - 原始 schema 片段
 * @param context - 示例上下文（含 schemas 表）
 * @returns 解析后的 schema（解析不到时原样返回）
 */
function resolveSchema(schema: unknown, context: ExampleContext): Json | undefined {
  const raw = jsonObject(schema);
  if (!raw) return undefined;
  const ref = raw.$ref;
  if (typeof ref !== "string") return raw;
  return jsonObject(context.schemas[ref.replace("#/components/schemas/", "")]) ?? raw;
}

/**
 * 取出 schema 的实际类型（兼容 `type: ["null", "string"]` 写法）。
 *
 * @param schema - schema 片段
 * @returns 类型名（未知时为空串）
 */
function schemaType(schema: Json): string {
  const type = schema.type;
  if (typeof type === "string") return type;
  if (Array.isArray(type)) {
    const found = type.find((item): item is string => typeof item === "string" && item !== "null");
    return found ?? "";
  }
  if (schema.properties) return "object";
  if (schema.items) return "array";
  return "";
}

/**
 * 按 `format` / `pattern` 推导字符串样例。
 *
 * @param schema - 字符串 schema
 * @returns 样例（无匹配时 `undefined`）
 */
function shapedString(schema: Json): string | undefined {
  const format = schema.format;
  const fromFormat = typeof format === "string" ? FORMAT_SAMPLES[format] : undefined;
  if (fromFormat !== undefined) return fromFormat;
  const pattern = schema.pattern;
  if (typeof pattern !== "string") return undefined;
  return PATTERN_SAMPLES.find(([token]) => pattern.includes(token))?.[1];
}

/**
 * 生成字符串示例值。
 *
 * @param schema - 字符串 schema
 * @param key - 属性名（用于挑演示值）
 * @returns 示例字符串
 */
function stringExample(schema: Json, key: string): string {
  const constant = schema.const;
  if (typeof constant === "string") return constant;
  const enumValues = schema.enum;
  if (Array.isArray(enumValues) && typeof enumValues[0] === "string") return enumValues[0];
  const demo = DEMO_IDS[key] ?? DEMO_STRINGS[key];
  if (demo !== undefined) return demo;
  if (key.endsWith("Id")) return `${key.slice(0, -2).toLowerCase()}_demo01`;
  return shapedString(schema) ?? "demo";
}

/**
 * 生成数组示例（单个元素）。
 *
 * @param schema - 数组 schema
 * @param key - 属性名
 * @param context - 示例上下文
 * @returns 单元素数组（无 `items` 时为空数组）
 */
function arrayExample(schema: Json, key: string, context: ExampleContext): unknown[] {
  const items = schema.items;
  if (!items) return [];
  return [valueExample(items, key, { ...context, depth: context.depth + 1 })];
}

/**
 * 生成数字示例（优先取 `minimum`）。
 *
 * @param schema - 数字 schema
 * @returns 示例数字
 */
function numberExample(schema: Json): number {
  const minimum = schema.minimum;
  return typeof minimum === "number" ? minimum : 1;
}

/**
 * 合并 `allOf` 各分支的 object 属性。
 *
 * @param branches - `allOf` 分支
 * @param key - 属性名
 * @param context - 示例上下文
 * @returns 合并后的示例对象
 */
function allOfExample(branches: readonly unknown[], key: string, context: ExampleContext): Json {
  const properties: Json = {};
  for (const branch of branches) {
    const part = valueExample(branch, key, context);
    if (part && typeof part === "object") Object.assign(properties, part);
  }
  return properties;
}

/**
 * 生成 object 示例（包含全部已声明属性）。
 *
 * @param schema - object schema
 * @param context - 示例上下文
 * @returns 示例对象（无属性时为 `{}`）
 */
function objectExample(schema: Json, context: ExampleContext): Json {
  const properties = schema.properties;
  const propertyMap = jsonObject(properties);
  if (!propertyMap) return {};
  const example: Json = {};
  for (const [key, propertySchema] of Object.entries(propertyMap)) {
    example[key] = valueExample(propertySchema, key, { ...context, depth: context.depth + 1 });
  }
  return example;
}

/**
 * 按 schema 类型分派示例值。
 *
 * @param raw - 已解析的 schema
 * @param key - 属性名
 * @param context - 示例上下文
 * @returns 示例值
 */
function typedExample(raw: Json, key: string, context: ExampleContext): unknown {
  const type = schemaType(raw);
  if (type === "object") return objectExample(raw, context);
  if (type === "array") return arrayExample(raw, key, context);
  if (type === "string") return stringExample(raw, key);
  if (type === "integer" || type === "number") return numberExample(raw);
  if (type === "boolean") return true;
  if (type === "null") return null;
  return {};
}

/**
 * 按 schema 生成任意示例值。
 *
 * @param schema - schema 片段
 * @param key - 属性名（用于挑演示值）
 * @param context - 示例上下文
 * @returns 示例值（超深/未知时返回 `null`）
 */
function exampleFromSchema(raw: Json, key: string, context: ExampleContext): unknown {
  if (raw.const !== undefined) return raw.const;
  const composite = raw.oneOf ?? raw.anyOf;
  if (Array.isArray(composite)) return valueExample(composite[0], key, context);
  const allOf = jsonArray(raw.allOf);
  if (allOf) return allOfExample(allOf, key, context);
  const enumValues = raw.enum;
  if (Array.isArray(enumValues) && enumValues.length > 0) return enumValues[0];
  return typedExample(raw, key, context);
}

function valueExample(schema: unknown, key: string, context: ExampleContext): unknown {
  if (context.depth > MAX_DEPTH) return null;
  const raw = resolveSchema(schema, context);
  return raw ? exampleFromSchema(raw, key, context) : null;
}

/**
 * 给一个媒体类型对象补示例（已有示例时跳过，保持幂等）。
 *
 * @param media - JSON 媒体对象（任意形态）
 * @param context - 示例上下文
 * @param name - 示例名（`success` / `typical`）
 */
function applyMediaExample(media: unknown, context: ExampleContext, name: string): void {
  const holder = jsonObject(media);
  if (!holder) return;
  if (holder.examples !== undefined || holder.example !== undefined) return;
  holder.examples = {
    [name]: {
      summary: name === "success" ? "成功响应" : "典型请求",
      value: valueExample(holder.schema, "", { ...context, depth: 0 }),
    },
  };
}

/**
 * 取请求体的 JSON 媒体对象。
 *
 * @param operation - 操作对象
 * @returns 媒体对象（无 JSON 请求体时 `undefined`）
 */
function jsonRequestBody(operation: Json): Json | undefined {
  const requestBody = jsonObject(operation.requestBody);
  const content = jsonObject(requestBody?.content);
  if (!content) return undefined;
  return jsonObject(content["application/json"]) ?? undefined;
}

/**
 * 取响应里的 JSON 媒体对象。
 *
 * @param raw - 单个响应对象（任意形态）
 * @returns 媒体对象（无 JSON 内容时 `undefined`）
 */
function responseJsonMedia(raw: unknown): Json | undefined {
  const content = jsonObject(jsonObject(raw)?.content);
  if (!content) return undefined;
  return jsonObject(content["application/json"]) ?? undefined;
}

/**
 * 取第一个带 JSON 内容的 2xx 响应媒体对象。
 *
 * @param responses - `operation.responses`（任意形态）
 * @returns 媒体对象（无可用响应时 `undefined`）
 */
function firstSuccessMedia(responses: unknown): Json | undefined {
  const responseMap = jsonObject(responses);
  if (!responseMap) return undefined;
  for (const [status, raw] of Object.entries(responseMap)) {
    if (!status.startsWith("2") || EMPTY_STATUSES[status] === true) continue;
    const media = responseJsonMedia(raw);
    if (media) return media;
  }
  return undefined;
}

/**
 * 给所有 App operation 补请求/成功响应示例（原地修改，幂等）。
 *
 * @param spec - `generateAppSpec()` 产出的文档
 */
export function applyAppExamples(spec: OpenAPIDocument<"3.2.0">): void {
  const doc = jsonObject(spec) ?? {};
  const components = jsonObject(doc.components) ?? {};
  const schemas = jsonObject(components.schemas) ?? {};
  const context: ExampleContext = { schemas, depth: 0 };
  const paths = jsonObject(doc.paths) ?? {};
  for (const pathItem of Object.values(paths)) {
    const pathRecord = jsonObject(pathItem);
    if (!pathRecord) continue;
    for (const [method, rawOperation] of Object.entries(pathRecord)) {
      if (HTTP_METHODS[method] !== true) continue;
      const operation = jsonObject(rawOperation);
      if (!operation) continue;
      applyMediaExample(jsonRequestBody(operation), context, "typical");
      applyMediaExample(firstSuccessMedia(operation.responses), context, "success");
    }
  }
}
