/**
 * 权限判定工具（契约 §4.3，第 1 轮代码审计 P0-1 修复 + 多角色审查 S1 收紧）。
 *
 * - admin 恒拥有全部权限点（服务端硬编码）
 * - user 默认仅 dashboard.view（多角色审查 S1：原「只读子集」让任意注册用户
 *   可枚举全平台用户/审计/API Key 元数据——水平信息泄露，管理域只读点全部收为
 *   admin-only，详见 docs/bug/多角色审查汇总.md S1）
 * - 自定义角色：查 roles.permissions 数组（仅可授 USER_GRANTABLE 子集）
 * - 提权防护：users.update 改 role 必须 admin（§4.3 规则 5，见 users procedure）
 */
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { roles } from "@/db/schema/roles";
import { CONTRACT_PERMISSION_POINTS, RBAC_PERMISSION_POINTS } from "@/lib/auth/permission-catalog";

/** Admin 专属权限点（含全部管理域只读点，S1 收紧）——静态查找表 */
export const ADMIN_ONLY_PERMISSIONS: Record<string, true> = Object.fromEntries(
  RBAC_PERMISSION_POINTS.flatMap((permission) =>
    permission === "dashboard.view" ? [] : [[permission, true] as const],
  ),
);

/**
 * 自定义角色可授予的权限点子集（非 Admin 专属）。
 *
 * S1 收紧后仅剩 dashboard.view：管理域全部权限点（读写）均为 admin-only，
 * 自定义角色不再承担后台管理细分（防默认角色/自定义角色成为信息泄露面）。
 */
export const USER_GRANTABLE_PERMISSIONS = ["dashboard.view"] as const;

/**
 * user 默认角色唯一权限点（S1 收紧：仅仪表盘，管理域全 admin-only）。
 */
const USER_DEFAULT_PERMISSION = "dashboard.view";

/** 普通/付费用户角色（v2.2 角色目录化；权限点相同，付费扩展点 P2） */
const REGULAR_ROLES = new Set(["normal-user", "paid-user"]);

/**
 * 同步版本权限判定（服务端快速路径）。
 *
 * - admin：恒 true
 * - normal-user / paid-user：仅 dashboard.view（v2.2）
 * - 自定义角色名：保守返回 false（服务端异步版查库）
 *
 * @param role - 用户角色
 * @param permission - 权限点（如 "users.view"）
 * @returns 是否拥有
 */
export function hasPermissionSync(role: string, permission: string): boolean {
  if (role === "admin") return true;
  if (REGULAR_ROLES.has(role)) return permission === USER_DEFAULT_PERMISSION;
  return false;
}

/**
 * 列出角色可访问的权限点集合（P2-10 菜单过滤的服务端注入源）。
 *
 * - admin：全量权限点（RBAC + internal 前缀点 + API Key scopes，admin 硬短路——菜单
 *   过滤不得隐藏任何管理项，含 NavExtension 声明的 internal:* 点）
 * - normal-user / paid-user：仅 dashboard.view（v2.2）
 * - 自定义角色：roles.permissions 数组；角色不存在或已禁用 → 空集
 *   （OCR-M1：内置角色同样受 enabled 约束，故统一查库校验）
 *
 * 与 {@link hasPermission} 共用同一取数路径，两处判定不会漂移。
 *
 * @param role - 用户角色（admin / normal-user / paid-user / 自定义角色名）
 * @returns 可访问权限点数组（可能为空）
 */
export async function listGrantedPermissions(role: string): Promise<string[]> {
  if (role === "admin") return [...CONTRACT_PERMISSION_POINTS];
  const [row] = await db.select().from(roles).where(eq(roles.name, role)).limit(1);
  if (!row || !(row.enabled ?? true)) return [];
  if (REGULAR_ROLES.has(role)) return [USER_DEFAULT_PERMISSION];
  return row.permissions ?? [];
}

/**
 * 异步版本权限判定（自定义角色查 roles 表）。
 *
 * v2.2：角色 enabled=false → 一律无权限（角色禁用即时失效）。
 * OCR-M1：内置角色（normal-user/paid-user）同样受 enabled 约束——管理端允许
 * 禁用非 admin 内置角色，若权限判定走 sync 快速路径会放行已禁用角色；
 * 统一查库校验（admin 不可禁用，恒 true）。
 *
 * @param role - 用户角色（admin / normal-user / paid-user / 自定义角色名）
 * @param permission - 权限点
 * @returns 是否拥有
 */
export async function hasPermission(role: string, permission: string): Promise<boolean> {
  if (role === "admin") return true;
  return (await listGrantedPermissions(role)).includes(permission);
}
