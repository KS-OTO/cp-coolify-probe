/**
 * App REST（/api/v1）**请求头参数**声明：把"只写在散文里"的头部契约写成 `parameters`。
 *
 * 对应 `docs/audit/api-docs-review-2026-11-22.md` §5 #3（`Idempotency-Key`、
 * `X-API-Version`、`If-None-Match` 声明为 header 参数）与 #13 的请求侧一致性：
 * - `X-API-Version`：全端点必带（`src/server/app-rest/handler.ts` 版本闸门，缺失/≠2 → `400 EC-54`）；
 * - `Idempotency-Key`：仅实现里真正校验的端点声明（`devices/device-actions.ts:104`
 *   `requireIdempotencyKey`、`entries/procedures.ts`、`network/procedures.ts`、
 *   `policies/procedures.ts` 的 `runIdempotent`）；
 * - `X-Client-Timestamp`：仅心跳读取（`devices/procedures.ts` `HEARTBEAT_TIMESTAMP_HEADER`），可选、不影响结果；
 * - `If-None-Match`：仅策略快照读取（`policies/snapshot-procedures.ts:170`，请求头优先于
 *   已废弃的 `ifNoneMatch` query 别名）。
 *
 * 仅作用于 App spec（`generateAppSpec`），管理面 CP 快照不受影响。
 */
import type { OpenAPIDocument } from "@orpc/openapi";

import { asRecord, jsonObject } from "@/lib/json";

/** 版本闸门头名（与 `src/server/app-rest/handler.ts` 的 `API_VERSION_HEADER` 同名） */
export const API_VERSION_HEADER = "X-API-Version";

/** 幂等键头名 */
export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";

/** 客户端时间戳头名（心跳专用） */
export const CLIENT_TIMESTAMP_HEADER = "X-Client-Timestamp";

/** 条件请求头名（策略快照专用） */
export const IF_NONE_MATCH_HEADER = "If-None-Match";

/** OpenAPI `parameters` 中的 header 参数对象 */
export interface HeaderParameter {
  readonly name: string;
  readonly in: "header";
  readonly required: boolean;
  readonly description: string;
  readonly schema: Readonly<Record<string, unknown>>;
}

/** 版本头：全端点必带，取值只有 `2` */
export const API_VERSION_PARAM: HeaderParameter = {
  name: API_VERSION_HEADER,
  in: "header",
  required: true,
  description: "所有 `/api/v1/**` 请求必带。取值必须是 `2`；缺失或不同一律返回 `400 EC-54`。",
  schema: { type: "string", enum: ["2"] },
};

/**
 * 幂等键参数。
 *
 * @param required - 是否必填（`entries.createEntry` 在 `validateOnly=true` 时免除）
 * @param note - 该端点的额外说明
 * @returns header 参数对象
 */
function idempotencyParam(required: boolean, note: string): HeaderParameter {
  return {
    name: IDEMPOTENCY_KEY_HEADER,
    in: "header",
    required,
    description: `客户端生成的 UUIDv7，作用域为「账号 + 端点 + 键」。同一键重放返回首次结果；同键不同体返回重放冲突。${note}`,
    schema: { type: "string", format: "uuid" },
  };
}

/** 客户端时间戳参数（心跳只有它读取，可选） */
const CLIENT_TIMESTAMP_PARAM: HeaderParameter = {
  name: CLIENT_TIMESTAMP_HEADER,
  in: "header",
  required: false,
  description: "设备心跳的可选 RFC 3339 UTC 时间戳；时钟偏差不影响结果，只用于诊断记录。",
  schema: { type: "string", format: "date-time" },
};

/** 条件读取参数（策略快照弱 ETag） */
const IF_NONE_MATCH_PARAM: HeaderParameter = {
  name: IF_NONE_MATCH_HEADER,
  in: "header",
  required: false,
  description:
    "上次快照的弱 `ETag` 校验值。命中返回 `304` 空体；优先级高于已废弃的 `ifNoneMatch` 查询参数。",
  schema: { type: "string" },
};

/**
 * operationId → 该端点额外声明的请求头参数（版本头由 {@link applyAppRequestHeaders} 统一追加）。
 *
 * 只登记**实现里真正读取**的头：未登记的端点缺这些头不会有任何行为差异。
 */
export const APP_OPERATION_HEADER_PARAMS: Readonly<Record<string, readonly HeaderParameter[]>> = {
  "devices.deviceAction": [idempotencyParam(true, "`action` 缺省为 `remove`。")],
  "entries.createEntry": [
    idempotencyParam(false, "除非 `validateOnly=true` 否则必填；格式不合法按 `422 EC-55` 校验。"),
  ],
  "entries.updateEntry": [idempotencyParam(true, "空补丁返回 `422 EC-55`。")],
  "network.putNetworkPolicy": [
    idempotencyParam(true, "`expectedRevision` 必须与服务端修订号一致。"),
  ],
  "policies.createPolicy": [idempotencyParam(true, "MVP 阶段每个账号只允许一个启用中的规则集。")],
  "policies.renamePolicy": [idempotencyParam(true, "重放返回首次结果，并带 `replayed=true`。")],
  "devices.heartbeat": [CLIENT_TIMESTAMP_PARAM],
  "policies.getPolicySnapshot": [IF_NONE_MATCH_PARAM],
};

/** HTTP method 名（`paths.*` 下的操作键），用于过滤 `parameters`/`servers` 等兄弟字段 */
const HTTP_METHODS: Readonly<Record<string, true>> = {
  get: true,
  post: true,
  put: true,
  patch: true,
  delete: true,
  options: true,
  head: true,
  trace: true,
};

/**
 * 判断同一 `in` + `name` 的 header 参数是否已存在（避免重复声明）。
 *
 * @param parameters - 现有参数数组（元素形态未知）
 * @param param - 待添加的参数
 * @returns 已存在时为 `true`
 */
function hasHeaderParameter(parameters: readonly unknown[], param: HeaderParameter): boolean {
  return parameters.some((raw) => {
    if (!raw || typeof raw !== "object") return false;
    const candidate = asRecord(raw);
    return candidate.in === "header" && candidate.name === param.name;
  });
}

/**
 * 给单个 operation 合并版本头与按端点登记的请求头（幂等）。
 *
 * @param raw - 操作对象（任意形态）
 */
function mergeHeaderParameters(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const operation = asRecord(raw);
  const operationId = operation.operationId;
  if (typeof operationId !== "string") return;
  const existing = Array.isArray(operation.parameters) ? (operation.parameters as unknown[]) : [];
  const declared: unknown[] = [...existing];
  for (const param of [API_VERSION_PARAM, ...(APP_OPERATION_HEADER_PARAMS[operationId] ?? [])]) {
    if (hasHeaderParameter(declared, param)) continue;
    declared.push({ ...param });
  }
  operation.parameters = declared;
}

/**
 * 给每个 App operation 追加版本头与按端点登记的请求头（原地修改，幂等）。
 *
 * @param spec - `generateAppSpec()` 产出的文档
 */
export function applyAppRequestHeaders(spec: OpenAPIDocument<"3.2.0">): void {
  const doc = asRecord(spec);
  const paths = jsonObject(doc.paths) ?? {};
  for (const pathItem of Object.values(paths)) {
    const operations = jsonObject(pathItem);
    if (!operations) continue;
    for (const [method, raw] of Object.entries(operations)) {
      if (HTTP_METHODS[method] === true) mergeHeaderParameters(raw);
    }
  }
}
