/**
 * OAuth 角色规则数据访问层（契约 v2.2 §2.4）。
 *
 * - 管理 oauth_provider_roles 表（list/upsert/delete）
 * - findRule：登录判定热路径（resolveOAuthLoginDecision 依赖注入装配）
 * - aggregateDiscoveredRoles：oauth.roles.sync 数据源（external_role_provider 归属聚合）
 *
 * @remarks
 * - 仅限服务端调用（import "server-only"）
 * - 权限/业务校验在 Server Action / oRPC 层（本层薄）
 */
import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";

import { nanoid } from "nanoid";

import { db } from "@/db";
import {
  oauthProviderRoles,
  type NewOAuthProviderRole,
  type OAuthProviderRole,
} from "@/db/schema/oauth-provider-roles";
import { users } from "@/db/schema/users";

// ─── DTO ───────────────────────────────────────────

/** 安全 DTO（无敏感字段，本表本就无 secret） */
export interface OAuthRoleRuleDTO {
  id: string;
  providerId: string;
  externalRole: string;
  access: "allowed" | "denied";
  mappedRole: string;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 登录判定用规则（最小形状） */
export interface OAuthRoleRuleLite {
  access: "allowed" | "denied";
  mappedRole: string;
}

// ─── 工具 ──────────────────────────────────────────

/** 行 → DTO */
function toDTO(row: OAuthProviderRole): OAuthRoleRuleDTO {
  return {
    id: row.id,
    providerId: row.providerId,
    externalRole: row.externalRole,
    access: row.access,
    mappedRole: row.mappedRole,
    note: row.note,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ─── 查询 ──────────────────────────────────────────

/**
 * 按源列出全部规则。
 *
 * @param providerId - OAuth 提供方 provider_id
 * @returns 规则 DTO 列表（按 externalRole 排序）
 */
export async function listByProvider(providerId: string): Promise<OAuthRoleRuleDTO[]> {
  const rows = await db
    .select()
    .from(oauthProviderRoles)
    .where(eq(oauthProviderRoles.providerId, providerId))
    .orderBy(oauthProviderRoles.externalRole);
  return rows.map(toDTO);
}

/**
 * 登录判定热路径：查询单条规则。
 *
 * @param providerId - 提供方
 * @param externalRole - 外部角色名
 * @returns 规则（access/mappedRole）或 null（未配置）
 */
export async function findRule(
  providerId: string,
  externalRole: string,
): Promise<OAuthRoleRuleLite | null> {
  const [row] = await db
    .select({ access: oauthProviderRoles.access, mappedRole: oauthProviderRoles.mappedRole })
    .from(oauthProviderRoles)
    .where(
      and(
        eq(oauthProviderRoles.providerId, providerId),
        eq(oauthProviderRoles.externalRole, externalRole),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * sync 数据源：聚合该源已登录用户的外部角色快照（去重、非空）。
 *
 * OCR-M1：去重与 NULL 过滤下沉 SQL（selectDistinct + isNotNull），
 * 避免全量行拉入内存；热点路径配合 external_role_provider 索引（迁移 0011）。
 *
 * @param providerId - 提供方
 * @returns 外部角色名数组（external_role_provider 归属过滤）
 */
export async function aggregateDiscoveredRoles(providerId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ externalRole: users.externalRole })
    .from(users)
    .where(and(eq(users.externalRoleProvider, providerId), isNotNull(users.externalRole)));
  return rows
    .map((row) => row.externalRole)
    .filter((role): role is string => role !== null)
    .toSorted();
}

// ─── 写入 ──────────────────────────────────────────

/**
 * 幂等写入：已存在（provider_id + external_role）则更新，否则插入。
 *
 * OCR-M1：DB 级原子 upsert（onConflictDoUpdate），消除 select-then-write
 * TOCTOU 竞态（并发同规则写入不再以 unique 冲突告终）。
 *
 * @param input - 规则入参
 * @returns 更新/插入后的 DTO
 */
export async function upsertRule(
  input: Omit<NewOAuthProviderRole, "id" | "createdAt" | "updatedAt">,
): Promise<OAuthRoleRuleDTO> {
  const [row] = await db
    .insert(oauthProviderRoles)
    .values({
      id: nanoid(21),
      ...input,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [oauthProviderRoles.providerId, oauthProviderRoles.externalRole],
      set: {
        access: input.access,
        mappedRole: input.mappedRole,
        note: input.note ?? null,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error("Failed to upsert oauth role rule");
  return toDTO(row);
}

/**
 * 删除规则。
 *
 * @param id - 规则 ID
 * @returns 是否生效（0=目标不存在，OCR-M1：调用方映射 NOT_FOUND）
 */
export async function deleteRule(id: string): Promise<number> {
  const rows = await db
    .delete(oauthProviderRoles)
    .where(eq(oauthProviderRoles.id, id))
    .returning({ id: oauthProviderRoles.id });
  return rows.length;
}
