/**
 * 系统内置角色（RBAC 单一事实源，v2.2 角色目录化）。
 *
 * 预置角色不可删除/改名/编辑（仅可启停，admin 不可禁用）；界面「内置」标记
 * 与只读判断共用本常量。v2.2 起单一事实源为 src/lib/auth/role-guard.ts
 * （BUILTIN_ROLE_NAMES），本文件保持 re-export 兼容既有引用。
 */
import { BUILTIN_ROLE_NAMES, isBuiltinRole as isBuiltinRoleImpl } from "@/lib/auth/role-guard";

export { BUILTIN_ROLE_NAMES };

/** 兼容别名：v2.1 的 BUILTIN_ROLES 引用（新代码请用 BUILTIN_ROLE_NAMES） */
export const BUILTIN_ROLES = BUILTIN_ROLE_NAMES as readonly string[];

/**
 * 判断角色是否为系统内置角色。
 *
 * @param name - 角色名
 * @returns 是否内置角色
 */
export function isBuiltinRole(name: string): boolean {
  return isBuiltinRoleImpl(name);
}
