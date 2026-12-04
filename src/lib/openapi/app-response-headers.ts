/**
 * App REST（/api/v1）响应契约补强：常驻响应头 + 错误信封 schema 收敛 + 请求体上限 413 声明。
 *
 * 对应 `docs/audit/api-docs-review-2026-11-22.md` §5 与 D1 收口（2026-11-22）：
 * - #1：6 MiB 请求体上限（`APP_REST_MAX_BODY_SIZE`）未进 spec，超限 413 无声明；
 * - #15：成功响应缺 `RateLimit-*` / `X-Trace-Id` 声明，额度查询端点无文档；
 * - D1：错误响应 schema 从 `oneOf [EcNN…, UndefinedError]` 收敛为单一
 *   `AppErrorEnvelope`（7 字段契约信封），运行时由
 *   `src/server/app-rest/error-envelope.ts` 保证 ≥400 响应一律该形态。
 *
 * 仅作用于 App spec（`generateAppSpec`）：管理面 `/api/rpc` 快照
 * （`docs/contracts/openapi/cp.snapshot.json`）不受影响，避免跨域漂移。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { jsonObject } from "@/lib/json";
import { APP_REST_MAX_BODY_SIZE } from "@/server/security-plugins";

/** 传输层超限目录码（`errors.yaml` EC-905；oRPC 内部符号名为 `PAYLOAD_TOO_LARGE`） */
export const PAYLOAD_TOO_LARGE_CODE = "EC-905";

/** 6 MiB 的 MiB 表示（文档用，随 `APP_REST_MAX_BODY_SIZE` 同步） */
const BODY_LIMIT_MIB = APP_REST_MAX_BODY_SIZE / (1024 * 1024);

/**
 * 通用响应头组件名（`components.headers` 键）。
 *
 * 成功响应常驻 `X-Request-Id` / `X-Trace-Id` / `RateLimit-*`；
 * `Retry-After` 只在拒绝（限流/服务繁忙）时出现。
 */
const HEADER_COMPONENTS = {
  XRequestId: {
    description: "请求关联 ID（与日志/审计同源；客户端应回传用于排障）",
    schema: { type: "string", format: "uuid" },
  },
  XTraceId: {
    description: "链路追踪 ID（32 位小写 hex；每次请求唯一，跨日志/审计/错误体同源）",
    schema: { type: "string", pattern: "^[0-9a-f]{32}$" },
  },
  RateLimitLimit: {
    description: "当前端点频控窗口内允许的请求数（未设频控的端点不返回该组头）",
    schema: { type: "integer", minimum: 1 },
  },
  RateLimitRemaining: {
    description: "当前窗口剩余可用次数（成功响应即下发，无需等 429）",
    schema: { type: "integer", minimum: 0 },
  },
  RateLimitReset: {
    description: "窗口重置时间（Unix 秒）",
    schema: { type: "integer", minimum: 0 },
  },
  RetryAfter: {
    description: "建议重试等待秒数（仅限流/服务繁忙等拒绝响应出现）",
    schema: { type: "integer", minimum: 1 },
  },
} as const;

/** 成功响应常驻头（含额度：端侧无需等 429 即可读剩余次数） */
const SUCCESS_HEADERS = {
  "x-request-id": { $ref: "#/components/headers/XRequestId" },
  "x-trace-id": { $ref: "#/components/headers/XTraceId" },
  "ratelimit-limit": { $ref: "#/components/headers/RateLimitLimit" },
  "ratelimit-remaining": { $ref: "#/components/headers/RateLimitRemaining" },
  "ratelimit-reset": { $ref: "#/components/headers/RateLimitReset" },
} as const;

/** 拒绝响应（4xx/5xx）在上面的基础上再加 `Retry-After` */
const REJECTION_HEADERS = {
  ...SUCCESS_HEADERS,
  "retry-after": { $ref: "#/components/headers/RetryAfter" },
} as const;

/** 需要先清掉的内联旧声明（`applyResponseHeader` 在 spec.ts 里写的同名字段） */
const GENERIC_HEADER_NAMES = Object.keys(REJECTION_HEADERS);

/** 多字段校验项（与 `docs/contracts/schema/envelope.schema.json` `$defs.fieldError` 对齐） */
const FIELD_ERROR_SCHEMA = {
  title: "FieldError",
  type: "object",
  required: ["field", "reason"],
  additionalProperties: true,
  properties: {
    field: { type: "string", maxLength: 256 },
    reason: { type: "string" },
    messageKey: { type: "string" },
  },
} as const;

/** 错误 `data` 唯一合法形态（与 `$defs.errorData` 对齐；未判定分支整块省略） */
const ERROR_DATA_SCHEMA = {
  title: "ErrorData",
  type: "object",
  additionalProperties: true,
  properties: {
    reason: { type: "string", pattern: "^[A-Za-z][A-Za-z0-9_]{0,63}$" },
    field: { type: "string", maxLength: 256 },
    fields: {
      type: "array",
      minItems: 1,
      maxItems: 200,
      items: { $ref: "#/components/schemas/FieldError" },
    },
    hint: { type: "string" },
    retryAfter: { type: "integer", minimum: 0, maximum: 604800 },
  },
  dependentSchemas: { fields: { not: { required: ["field"] } } },
} as const;

/** 7 字段契约错误信封（`envelope.schema.json` 错误分支，code 恒为目录 EC-nn） */
const APP_ERROR_ENVELOPE_SCHEMA = {
  title: "AppErrorEnvelope",
  type: "object",
  additionalProperties: false,
  required: ["code", "messageKey", "message", "data", "traceId", "requestId", "serverTime"],
  properties: {
    code: { type: "string", pattern: "^EC-(0[1-9]|[1-9][0-9]|[1-9][0-9]{2})$" },
    messageKey: {
      type: "string",
      pattern: "^[a-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)*$",
      description: "文案键。端侧只认 key，不内置中文；三语（zh-CN/zh-Hant/en）由文案仓下发。",
    },
    message: {
      type: ["string", "null"],
      description: "服务端日志/工单用的可读串，禁止直接展示给用户。",
    },
    data: { anyOf: [{ type: "null" }, { $ref: "#/components/schemas/ErrorData" }] },
    traceId: { type: "string", pattern: "^[0-9a-f]{32}$" },
    requestId: { type: "string", pattern: "^req_[0-9A-Za-z-]{10,32}$" },
    serverTime: { type: "string", format: "date-time" },
  },
} as const;

const PAYLOAD_TOO_LARGE_DESCRIPTION = `请求体超限被前置拦截（>${BODY_LIMIT_MIB} MiB 返回 413 \`${PAYLOAD_TOO_LARGE_CODE}\`，7 字段契约信封，见 info §1）`;

/**
 * 为单个响应重建通用头声明（幂等：先删内联旧声明再挂 `$ref`）。
 *
 * @param status - HTTP 状态码文本
 * @param response - 响应对象（原地修改）
 */
function applyResponseHeaders(status: string, response: unknown): void {
  const res = jsonObject(response);
  if (!res) return;
  const headers = jsonObject(res.headers) ?? {};
  for (const name of GENERIC_HEADER_NAMES) delete headers[name];
  Object.assign(headers, status.startsWith("2") ? SUCCESS_HEADERS : REJECTION_HEADERS);
  res.headers = headers;
}

/**
 * 声明 413：有请求体的操作补通用 413；已有 413（诊断 EC-76）只补说明。
 *
 * @param operation - 操作对象（原地修改）
 */
function applyPayloadTooLarge(operation: Record<string, unknown>): void {
  if (operation.requestBody === undefined) return;
  const map = jsonObject(operation.responses);
  if (!map) return;
  const existing = jsonObject(map["413"]);
  if (existing) {
    const res = existing;
    const description = typeof res.description === "string" ? res.description : "";
    // 幂等：同一文档重复施加策略时不重复追加说明。
    if (description.includes(PAYLOAD_TOO_LARGE_CODE)) return;
    res.description = description
      ? `${description}；${PAYLOAD_TOO_LARGE_DESCRIPTION}`
      : PAYLOAD_TOO_LARGE_DESCRIPTION;
    return;
  }
  map["413"] = {
    description: PAYLOAD_TOO_LARGE_DESCRIPTION,
    // 413 由框架前置拦截，仍下发链路 ID（info §1 承诺「所有响应均带」），
    // 但无业务频控，故只声明两个链路头，不挂 RateLimit-*/Retry-After。
    headers: {
      "x-request-id": { $ref: "#/components/headers/XRequestId" },
      "x-trace-id": { $ref: "#/components/headers/XTraceId" },
    },
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/AppErrorEnvelope" },
      },
    },
  };
}

/**
 * 错误响应 schema 收敛：全部 ≥400 响应统一引用 `AppErrorEnvelope`（D1）。
 *
 * oRPC 原生按错误码展开 `EcNN`/`UndefinedError` 等组件；运行时信封归一化
 * （`src/server/app-rest/error-envelope.ts`）已把这些形态收编为 7 字段
 * 契约信封，spec 若仍声明旧形态会反向与实现矛盾（规范漂移），故原地替换。
 *
 * @param operation - 操作对象（原地修改）
 */
function applyErrorEnvelope(operation: Record<string, unknown>): void {
  const responses = jsonObject(operation.responses);
  if (!responses) return;
  for (const [status, response] of Object.entries(responses)) {
    if (!status.startsWith("4") && !status.startsWith("5")) continue;
    const res = jsonObject(response);
    if (!res) continue;
    const content = jsonObject(res.content) ?? {};
    res.content = content;
    content["application/json"] = {
      schema: { $ref: "#/components/schemas/AppErrorEnvelope" },
    };
  }
}

/**
 * 删除收敛后失去引用的错误 schema 组件（幂等；引用扫描全文档）。
 *
 * @param schemas - `components.schemas`
 * @param doc - 已完成改写的完整文档（用于引用扫描）
 */
function pruneUnreferencedSchemas(
  schemas: Record<string, unknown>,
  doc: Record<string, unknown>,
): void {
  const serialized = JSON.stringify(doc);
  for (const name of Object.keys(schemas)) {
    if (!serialized.includes(`"#/components/schemas/${name}"`)) {
      delete schemas[name];
    }
  }
}

/**
 * 对单个响应集合逐条重建通用头。
 *
 * @param responses - `operation.responses`（任意形态）
 */
function applyResponses(responses: unknown): void {
  const responseMap = jsonObject(responses);
  if (!responseMap) return;
  for (const [status, response] of Object.entries(responseMap)) {
    applyResponseHeaders(status, response);
  }
}

/**
 * 对单个操作施加通用头 + 413 + 错误信封收敛。
 *
 * @param operation - 操作对象（任意形态，非对象直接跳过）
 */
function applyOperation(operation: unknown): void {
  const op = jsonObject(operation);
  if (!op) return;
  applyResponses(op.responses);
  applyPayloadTooLarge(op);
  applyErrorEnvelope(op);
}

/**
 * 对 App spec 施加响应契约补强（原地修改，幂等）。
 *
 * @param spec - `generateAppSpec()` 产出的文档
 */
export function applyAppResponsePolicy(spec: OpenAPIDocument<"3.2.0">): void {
  const doc = jsonObject(spec) ?? {};
  const components = jsonObject(doc.components) ?? {};
  doc.components = components;
  components.headers = { ...HEADER_COMPONENTS };
  const schemas = jsonObject(components.schemas) ?? {};
  components.schemas = schemas;
  schemas.FieldError = FIELD_ERROR_SCHEMA;
  schemas.ErrorData = ERROR_DATA_SCHEMA;
  schemas.AppErrorEnvelope = APP_ERROR_ENVELOPE_SCHEMA;
  const paths = jsonObject(doc.paths) ?? {};
  for (const pathItem of Object.values(paths)) {
    const operations = jsonObject(pathItem);
    if (!operations) continue;
    for (const operation of Object.values(operations)) {
      applyOperation(operation);
    }
  }
  pruneUnreferencedSchemas(schemas, doc);
}
