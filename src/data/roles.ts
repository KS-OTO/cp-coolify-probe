/**
 * 角色数据访问层
 *
 * - 管理自定义 RBAC 角色的 CRUD
 * - 角色定义独立于 better-auth 的内置角色体系
 *
 * @remarks
 * - 所有函数仅限服务端调用
 */
import "server-only";
import { count, eq } from "drizzle-orm";

import { db } from "@/db";
import { oauthProviderRoles } from "@/db/schema/oauth-provider-roles";
import { oauthProviders } from "@/db/schema/oauth-providers";
import { roles, type Role } from "@/db/schema/roles";
import { users } from "@/db/schema/users";

/** 角色 DTO */

/** 角色创建入参 */
export interface CreateRoleInput {
  name: string;
  description: string | undefined;
  permissions: string[] | undefined;
}

export interface UpdateRoleInput {
  name: string | undefined;
  description: string | undefined;
  permissions: string[] | undefined;
  /** OCR-M1：启停开关（v2.2 核心功能；此前未声明导致调用方双层 cast 绕过类型检查） */
  enabled: boolean | undefined;
}

/**
 * 获取所有角色列表
 *
 * @returns 角色 DTO 数组
 */
export async function listRoles(): Promise<Role[]> {
  return db.select().from(roles).orderBy(roles.createdAt);
}

/** 角色分页结果 */
export interface RolePage {
  /** 当前页角色（创建时间升序） */
  items: Role[];
  /** 过滤后角色总数 */
  total: number;
}

/**
 * 分页获取角色列表（管理台服务端分页）。
 *
 * 排序与 `listRoles` 一致（`created_at` 升序），追加 `id` 作为稳定 tiebreaker，
 * 避免同一毫秒创建的多条角色在翻页时漂移。
 *
 * @param input - 页码（从 1 起）与页大小（调用方已按契约收敛到 1~100）
 * @returns 当前页角色与总数
 */
export async function pageRoles(input: { page: number; pageSize: number }): Promise<RolePage> {
  const [countRows, items] = await Promise.all([
    db.select({ value: count() }).from(roles),
    db
      .select()
      .from(roles)
      .orderBy(roles.createdAt, roles.id)
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
  ]);
  const [row] = countRows;
  return { items, total: row?.value ?? 0 };
}

/**
 * 根据 ID 获取角色
 *
 * @param id - 角色 ID
 * @returns 角色或 null
 */
export async function getRoleById(id: string): Promise<Role | null> {
  const rows = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  return rows[0] ?? null;
}

/**
 * 按名称获取角色（OAuth 判定/角色目录校验用）。
 *
 * @param name - 角色名（精确匹配）
 * @returns 角色或 null
 */
export async function getRoleByName(name: string): Promise<Role | null> {
  const rows = await db.select().from(roles).where(eq(roles.name, name)).limit(1);
  return rows[0] ?? null;
}

/**
 * 创建角色
 *
 * @param input - 创建入参
 * @returns 创建的角色
 */
export async function createRole(input: CreateRoleInput): Promise<Role> {
  const id = (await import("nanoid")).nanoid(21);
  const inserted = await db
    .insert(roles)
    .values({
      id,
      name: input.name,
      description: input.description ?? null,
      permissions: input.permissions ?? [],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning();

  if (!inserted[0]) throw new Error("Failed to create role");
  return inserted[0];
}

/**
 * 更新角色
 *
 * @param id - 角色 ID
 * @param input - 更新字段
 * @returns 更新后的角色
 */
export async function updateRole(id: string, input: UpdateRoleInput): Promise<Role> {
  const updated = await db
    .update(roles)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(roles.id, id))
    .returning();

  if (!updated[0]) throw new Error("Role not found");
  return updated[0];
}

/**
 * 守卫化删除角色（OCR-B1：占用检查与删除同事务，消除 check-then-act 窗口）。
 *
 * 事务内 FOR UPDATE 锁定目标行后做三处引用计数（users.role /
 * oauth_provider_roles.mapped_role / oauth_providers.default_local_role），
 * 有引用返回 IN_USE；无引用删除。
 *
 * @param id - 角色 ID
 * @returns NOT_FOUND / IN_USE（含引用位置）或成功
 */
export async function deleteRoleGuarded(
  id: string,
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" | "IN_USE"; detail?: string }> {
  return db.transaction(async (tx) => {
    const [role] = await tx
      .select({ id: roles.id, name: roles.name })
      .from(roles)
      .where(eq(roles.id, id))
      .for("update");
    if (!role) return { ok: false, code: "NOT_FOUND" };
    const [userCount, ruleCount, providerCount] = await Promise.all([
      tx.$count(users, eq(users.role, role.name)),
      tx.$count(oauthProviderRoles, eq(oauthProviderRoles.mappedRole, role.name)),
      tx.$count(oauthProviders, eq(oauthProviders.defaultLocalRole, role.name)),
    ]);
    if (userCount > 0) return { ok: false, code: "IN_USE", detail: "被用户占用" };
    if (ruleCount > 0) return { ok: false, code: "IN_USE", detail: "被 OAuth 角色规则引用" };
    if (providerCount > 0)
      return { ok: false, code: "IN_USE", detail: "被 OAuth 提供方默认角色引用" };
    await tx.delete(roles).where(eq(roles.id, id));
    return { ok: true };
  });
}
