/**
 * OpenAPI spec 单一生成入口（D2 / D19）。
 *
 * `openapi:generate` 构建期输出、`/api/rpc/docs/spec.json`、
 * `/api/v1/docs/spec.json` 三处共用同一实现与同一缓存，杜绝 drift；
 * 首次请求生成后缓存，避免每个请求重复遍历 router（D19）。
 *
 * @remarks
 * 生成属于离线/文档工序：router 静态链会加载 `src/db`（模块顶层校验
 * `DATABASE_URL`），而生成过程从不执行查询（postgres 惰性连接）——
 * 缺失或为空时注入占位值即可；真实环境优先使用 `--env-file-if-exists` 注入。
 */
import { COMMON_ERROR_STATUS_MAP } from "@orpc/client";
import { getOpenAPIMeta, type OpenAPIDocument, OpenAPIGenerator } from "@orpc/openapi";
import { ZodToJsonSchemaConverter } from "@orpc/zod";

import {
  DEVICE_ERROR_STATUS_MAP,
  DIAGNOSTICS_ERROR_STATUS_MAP,
  FEEDBACK_ERROR_STATUS_MAP,
  ENTRY_ERROR_STATUS_MAP,
  NETWORK_ERROR_STATUS_MAP,
  NOTIFICATION_ERROR_STATUS_MAP,
  POLICY_ERROR_STATUS_MAP,
  RULE_DATA_ERROR_STATUS_MAP,
  STATS_ERROR_STATUS_MAP,
} from "@/extensions/app-rest-router";
import { AUTHENTICATED_PERMISSION } from "@/lib/auth/permission-catalog";
import { jsonObject } from "@/lib/json";
import { applyAppExamples } from "@/lib/openapi/app-examples";
import { applyAppOperationDocs } from "@/lib/openapi/app-operation-docs";
import { applyAppRequestHeaders } from "@/lib/openapi/app-request-headers";
import { applyAppResponsePolicy } from "@/lib/openapi/app-response-headers";
import { localizeSpecSuccessDescriptions } from "@/lib/openapi/app-response-localization";
import { buildSpecBase } from "@/lib/openapi/spec-base";
import { permissionOfProcedure } from "@/server/contracts/permissions";
import { BUSINESS_ERROR_STATUS_MAP } from "@/server/schemas/common";

/**
 * 内部扩展域键集合（src/extensions/** 经 internalAdminRouter 展开进主 router）。
 *
 * 当前为空：rule-data 已契约化并随主 spec 输出；机制保留供未来未契约化扩展域。
 */
const INTERNAL_EXTENSION_KEYS: Readonly<Record<string, true>> = {};

let specPromise: Promise<OpenAPIDocument<"3.2.0">> | undefined;

/**
 * 生成完整的 OpenAPI 文档（不含缓存）。
 *
 * @returns OpenAPI 3.1 文档
 */
function ensureSpecEnv(): void {
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "postgres://localhost:5432/openapi-spec-gen";
  }
  if (!process.env.BETTER_AUTH_SECRET) {
    process.env.BETTER_AUTH_SECRET = "openapi-spec-gen-placeholder-secret";
  }
  // 构建/CI 的离线 spec 生成没有真实站点 URL；OIDC 插件在模块加载时会
  // `new URL(BETTER_AUTH_URL)`。生产运行时仍必须显式配置，缺失即失败，
  // 不能用占位值掩盖部署错误。
  if (!process.env.BETTER_AUTH_URL && process.env.NODE_ENV !== "production") {
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
  }
}

function applyPermissionExtension(operation: unknown, permission: string | undefined): void {
  if (!operation || typeof operation !== "object" || !permission) return;
  const op = jsonObject(operation);
  if (!op) return;
  const security = op.security;
  if (!Array.isArray(security) || security.length === 0) return;
  if (permission === "authenticated") {
    // D1：登录级契约与 RBAC 权限点分离，避免把 authenticated 混入权限目录。
    op["x-auth"] = "authenticated";
  } else {
    op["x-permission"] = permission;
  }
}

const REQUEST_ID_HEADER = {
  description: "请求关联 ID（与日志/审计同源；客户端应回传用于排障）",
  schema: { type: "string", format: "uuid" },
} as const;
/** App/Server 共用的业务错误状态映射（单一来源，避免双份字面量漂移）。 */
const OPENAPI_ERROR_STATUS_MAP = {
  ...COMMON_ERROR_STATUS_MAP,
  ...BUSINESS_ERROR_STATUS_MAP,
  ...RULE_DATA_ERROR_STATUS_MAP,
  ...DEVICE_ERROR_STATUS_MAP,
  ...ENTRY_ERROR_STATUS_MAP,
  ...NETWORK_ERROR_STATUS_MAP,
  ...POLICY_ERROR_STATUS_MAP,
  ...STATS_ERROR_STATUS_MAP,
  ...DIAGNOSTICS_ERROR_STATUS_MAP,
  ...FEEDBACK_ERROR_STATUS_MAP,
  ...NOTIFICATION_ERROR_STATUS_MAP,
};

const RATE_LIMIT_HEADERS = {
  "ratelimit-limit": { schema: { type: "string" } },
  "ratelimit-remaining": { schema: { type: "string" } },
  "ratelimit-reset": { schema: { type: "string" } },
  "retry-after": { schema: { type: "string" } },
} as const;

/** 为单个响应补 x-request-id；错误/429 再补限流头。 */
function applyResponseHeader(status: string, response: unknown): void {
  if (!response || typeof response !== "object") return;
  const res = jsonObject(response);
  if (!res) return;
  const headers = jsonObject(res.headers) ?? {};
  headers["x-request-id"] = REQUEST_ID_HEADER;
  if (status === "429" || Number(status) >= 400) {
    Object.assign(headers, RATE_LIMIT_HEADERS);
  }
  if (status === "204" && res.content && Object.keys(res.content).length === 0) {
    delete res.content;
  }
  res.headers = headers;
}

/** 为所有响应补 x-request-id；错误/429 再补限流头，避免契约漏头。 */
function applyResponseHeaders(operation: Record<string, unknown>): void {
  const responses = operation.responses;
  if (!responses || typeof responses !== "object") return;
  for (const [status, response] of Object.entries(responses)) {
    applyResponseHeader(status, response);
  }
}

/** 为单个 operation 补权限扩展与响应头。 */
function applyOperationExtensions(
  operation: unknown,
  permissions: ReadonlyMap<string, string | undefined>,
): void {
  const op = jsonObject(operation);
  if (!op) return;
  const operationId = typeof op.operationId === "string" ? op.operationId : undefined;
  applyPermissionExtension(op, operationId ? permissions.get(operationId) : undefined);
  applyResponseHeaders(op);
}

function applyPermissionExtensions(
  spec: OpenAPIDocument<"3.2.0">,
  permissions: ReadonlyMap<string, string | undefined>,
): void {
  for (const pathItem of Object.values(spec.paths ?? {})) {
    const operations = jsonObject(pathItem);
    if (!operations) continue;
    for (const operation of Object.values(operations)) {
      applyOperationExtensions(operation, permissions);
    }
  }
}

async function generateSpec(): Promise<OpenAPIDocument<"3.2.0">> {
  ensureSpecEnv();

  // 动态 import：env 兜底必须先于 router 静态链的模块加载执行。
  const { router } = await import("@/server/router");
  const generator = new OpenAPIGenerator({
    converters: [new ZodToJsonSchemaConverter({ cache: true })],
  });
  const permissions = new Map<string, string | undefined>();

  const spec = await generator.generate(router, {
    filter: (procedure, path) => {
      const meta = getOpenAPIMeta(procedure);
      permissions.set(meta?.operationId ?? path.join("."), permissionOfProcedure(procedure));
      const topKey = path[0] ?? "";
      return !(topKey in INTERNAL_EXTENSION_KEYS);
    },
    base: buildSpecBase(),
    errorStatusMap: OPENAPI_ERROR_STATUS_MAP,
  });

  // 权限扩展只读 procedure 显式 meta（issue #114 / D1），不再从描述投影。
  applyPermissionExtensions(spec, permissions);

  // 生成器默认英文响应描述（`OK` 等）本地化为中文，与 App 面口径一致。
  localizeSpecSuccessDescriptions(spec);

  return spec;
}

/**
 * 获取进程级缓存的服务端 spec（并发首次请求共享同一个 Promise）。
 *
 * @returns OpenAPI 3.1 文档
 */
export async function getOpenApiSpec(): Promise<OpenAPIDocument<"3.2.0">> {
  specPromise ??= generateSpec();
  try {
    return await specPromise;
  } catch (error) {
    // 首次失败（DB/env 瞬时问题）不得毒化进程缓存。
    specPromise = undefined;
    throw error;
  }
}

let appSpecPromise: Promise<OpenAPIDocument<"3.2.0">> | undefined;

/** 清除缓存（测试 / 契约变更后重建）。 */
export function resetOpenApiSpecCache(): void {
  specPromise = undefined;
  appSpecPromise = undefined;
}

/**
 * 生成 App REST（/api/v1）文档（独立 router / 根元数据，进程级缓存）。
 *
 * @returns OpenAPI 3.2 文档
 */
async function generateAppSpec(): Promise<OpenAPIDocument<"3.2.0">> {
  ensureSpecEnv();
  const [{ internalAppRouter }, { buildAppSpecBase }] = await Promise.all([
    import("@/extensions/app-rest-router"),
    import("@/extensions/internal/rule-data/openapi-base"),
  ]);
  const generator = new OpenAPIGenerator({
    converters: [new ZodToJsonSchemaConverter({ cache: true })],
  });
  const permissions = new Map<string, string | undefined>();
  const spec = await generator.generate(internalAppRouter, {
    filter: (procedure, path) => {
      const meta = getOpenAPIMeta(procedure);
      // /api/v1 全端点均为 Casdoor JWT 受保护；无 RBAC 权限点即登录级。
      permissions.set(
        meta?.operationId ?? path.join("."),
        permissionOfProcedure(procedure) ?? AUTHENTICATED_PERMISSION,
      );
      return true;
    },
    base: buildAppSpecBase(),
    errorStatusMap: OPENAPI_ERROR_STATUS_MAP,
  });
  applyPermissionExtensions(spec, permissions);
  // App 面额外契约：常驻 RateLimit-*/X-Trace-Id 头 + 6 MiB 上限 413（审计 §5 #1/#15）。
  applyAppResponsePolicy(spec);
  // 操作文案改英文并与实现限流对齐（§5 #9）、请求头参数化（§5 #3）、成功/请求示例（§5 #9）。
  applyAppOperationDocs(spec);
  applyAppRequestHeaders(spec);
  applyAppExamples(spec);
  return spec;
}

/**
 * 获取 /api/v1 文档（缓存）。
 *
 * @returns OpenAPI 3.2 文档
 */
export async function getAppOpenApiSpec(): Promise<OpenAPIDocument<"3.2.0">> {
  appSpecPromise ??= generateAppSpec();
  try {
    return await appSpecPromise;
  } catch (error) {
    appSpecPromise = undefined;
    throw error;
  }
}
