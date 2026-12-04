/**
 * procedure HTTP 方法判定（认证/审计中间件共用）。
 *
 * @remarks 独立成文件，避免 `middlewares/index.ts` 触碰 500 行上限。
 */
import { getOpenAPIMeta } from "@orpc/openapi";

import { contractInput } from "@/lib/contract/input";

/** 读取契约的 HTTP 方法；无 procedure / 无元数据返回 undefined。 */
export function procedureMethod(procedure: unknown): string | undefined {
  if (!procedure) return undefined;
  try {
    return getOpenAPIMeta(contractInput<Parameters<typeof getOpenAPIMeta>[0]>(procedure))?.method;
  } catch {
    // 测试桩/未附加 OpenAPI 元数据的 procedure 不应让认证层 500。
    return undefined;
  }
}

/** 读取契约的 OpenAPI 路径；无 procedure / 无元数据返回 undefined。 */
export function procedureOpenApiPath(procedure: unknown): string | undefined {
  if (!procedure) return undefined;
  try {
    return getOpenAPIMeta(contractInput<Parameters<typeof getOpenAPIMeta>[0]>(procedure))?.path;
  } catch {
    return undefined;
  }
}

/**
 * 写语义判定：POST/PATCH/PUT/DELETE。
 *
 * 契约缺失 method 时按写处理（fail-safe）：宁可多一次实时会话校验与审计，
 * 也不能让未声明路由的写过程绕过。
 */
export function isWriteProcedure(procedure: unknown): boolean {
  const method = procedureMethod(procedure);
  if (!method) return true;
  return method === "POST" || method === "PATCH" || method === "DELETE" || method === "PUT";
}
