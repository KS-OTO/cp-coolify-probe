/**
 * 契约权限点元数据（issue #114 / D1）。
 *
 * 优先读取 `defineMeta("permission")` 的显式声明；旧契约仍可从 description
 * 的 `权限：...` 提取，但只接受 `permission-catalog` 中的合法值，避免把
 * “需登录”“organization:read”等文本误当成 RBAC 权限点。
 */
import { getOpenAPIMeta } from "@orpc/openapi";
import { defineMeta } from "@orpc/server";

import {
  AUTHENTICATED_PERMISSION,
  type ContractPermission,
  isContractPermission,
} from "@/lib/auth/permission-catalog";
import { contractInput } from "@/lib/contract/input";
import { asRecord } from "@/lib/json";

/** 显式权限元数据；多个中间件合并时后声明优先。 */
export const [permissionMeta, getPermission] = defineMeta(
  "permission",
  (incoming: ContractPermission, current: ContractPermission | undefined) => incoming ?? current,
);

/** 契约描述中的权限子句：`权限：api-keys.view` / `权限: 需 system.edit 权限点` */
const PERMISSION_CLAUSE_PATTERN = /权限[：:]\s*([^。；;\n]+)/i;
/** 权限点 token（允许 `organization:read` 这类资源:动作形式） */
const PERMISSION_TOKEN_PATTERN = /[a-z][a-z0-9-]*(?:[.:][a-z0-9-]+)*/gi;

/**
 * 从描述文本提取合法权限点。
 *
 * - `权限：仅需登录` / `protectedSpec` → `authenticated`
 * - `权限：users.view` → `users.view`
 * - 无声明或仅公开端点 → `undefined`
 * - 非目录 token（如 `need`、`protectedSpec`）会被忽略
 */
export function permissionFromDescription(description: string | undefined): string | undefined {
  const clause = description?.match(PERMISSION_CLAUSE_PATTERN)?.[1]?.replaceAll("`", "").trim();
  if (!clause || /公开|无需登录|游客|anonymous/i.test(clause)) return undefined;
  if (/protectedspec|authenticated|仅需登录|需登录|本人可/i.test(clause)) {
    return AUTHENTICATED_PERMISSION;
  }
  for (const match of clause.matchAll(PERMISSION_TOKEN_PATTERN)) {
    if (isContractPermission(match[0])) return match[0];
  }
  return undefined;
}

/** 从 procedure 的显式 meta 或 OpenAPI description 提取权限点。 */
export function permissionOfProcedure(procedure: unknown): string | undefined {
  if (!procedure || typeof procedure !== "object") return undefined;
  try {
    const explicit = getPermission(contractInput<Parameters<typeof getPermission>[0]>(procedure));
    if (explicit) return explicit;
    const meta = getOpenAPIMeta(contractInput<Parameters<typeof getOpenAPIMeta>[0]>(procedure));
    return permissionFromDescription(meta?.description);
  } catch {
    // 临时 procedure / 测试桩可能没有 oRPC 元数据结构；按未声明处理。
    return undefined;
  }
}

/** 带显式权限元数据的契约 procedure（结构最小面，避免把 oRPC 泛型泄漏到调用方）。 */
type PermissionMetaCapable = {
  meta(meta: ReturnType<typeof permissionMeta>): unknown;
};

/**
 * 将 description 中的合法权限点提升为 `permission` 显式元数据。
 *
 * 迁移期一次性使用：契约仍保留人类可读描述；运行时与 OpenAPI 生成统一读
 * 显式 meta，不再把中文描述当成权限真值。返回新对象，不修改入参。
 */
export function attachPermissionMeta<T extends Record<string, unknown>>(contracts: T): T {
  const result: Record<string, unknown> = { ...contracts };
  for (const [key, value] of Object.entries(result)) {
    if (!value || typeof value !== "object") continue;
    const procedure = contractInput<PermissionMetaCapable>(value);
    if (typeof procedure.meta !== "function") {
      // 嵌套路由（如 system.settings）继续下钻，避免漏挂显式 meta。
      result[key] = attachPermissionMeta(asRecord(value));
      continue;
    }
    const description = getOpenAPIMeta(
      contractInput<Parameters<typeof getOpenAPIMeta>[0]>(procedure),
    )?.description;
    const permission = permissionFromDescription(description);
    if (permission) {
      if (isContractPermission(permission)) {
        result[key] = procedure.meta(permissionMeta(permission));
      }
    }
  }
  return contractInput<T>(result);
}
