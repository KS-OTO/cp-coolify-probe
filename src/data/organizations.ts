/**
 * 组织数据访问层（better-auth organization 插件表）。
 *
 * - **读**：`organization` 插件表直查（drizzle），metadata 双态归一（A-56）。
 * - **写**：一律走 better-auth 1.7 官方 organization 端点（A-02 / A-19）——
 *   `create` 为官方 **system action**（无 session + `body.userId`），插件自动写入
 *   `creatorRole`（owner）member 行，租户不再是空壳；`update` / `delete` 经
 *   `runAsOrganizationMember` 桥接（见 `organizations-official-api.ts`）。
 *   本模块**不再有**「只插 organization 行」的自研写路径。
 * - 树形结构：`organization.parentId`（additionalFields）；description 存于
 *   `metadata.description`；memberCount 由 member 表实时统计。
 * - 成员与邀请：见 `organizations-members.ts`。
 *
 * @remarks 所有函数仅限服务端调用
 */
import "server-only";
import { and, asc, count, eq } from "drizzle-orm";

import { z } from "zod";

import { db } from "@/db";
import {
  memberTable,
  organizationTable,
  type PluginOrganization,
} from "@/db/schema/organization-plugin";
import { sessions } from "@/db/schema/users";
import { numberValue } from "@/lib/number";

import {
  orgApi,
  runAsOrganizationMember,
  toOrganizationError,
  type OrganizationActor,
} from "./organizations-official-api";

/** 组织 DTO（与既有 oRPC 契约输出保持一致） */
export interface Organization {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  memberCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateOrgInput {
  name: string;
  description: string | undefined;
  parentId: string | undefined;
  /** 可选「指定初始管理员」：额外以 admin 角色加入该用户（裁决 9.1-2） */
  initialAdminUserId: string | undefined;
}

export interface UpdateOrgInput {
  name: string | undefined;
  description: string | undefined;
  parentId: string | null | undefined;
}

/**
 * `organization.metadata` 的期望形状（A-56）：键值自由的扩展袋。
 * schema 解析即「非对象 / 数组 / null 一律收敛为空」的判定，不再自写类型守卫。
 */
const organizationMetadataSchema = z.record(z.string(), z.unknown());

/**
 * 由名称派生 slug（小写、非字母数字折叠为连字符）。
 *
 * @param name - 组织名称
 * @returns slug（无可用字符时返回空串，由调用方回退）
 */
function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * 生成唯一 slug（数据库 UNIQUE 约束兜底；冲突追加序号）。
 *
 * @param name - 组织名称
 * @param fallbackId - 名称为纯符号时使用的 ID 片段
 * @returns 唯一 slug
 */
async function createUniqueSlug(name: string, fallbackId: string): Promise<string> {
  const base = slugify(name) || `org-${fallbackId.slice(0, 8)}`;
  const existing = await db
    .select({ slug: organizationTable.slug })
    .from(organizationTable)
    .where(eq(organizationTable.slug, base))
    .limit(1);
  if (existing.length === 0) return base;

  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    const taken = await db
      .select({ id: organizationTable.id })
      .from(organizationTable)
      .where(eq(organizationTable.slug, candidate))
      .limit(1);
    if (taken.length === 0) return candidate;
  }
  // 极端冲突：以唯一 ID 收口（slug 仅用于 URL，名称仍保持原值）
  return `${base}-${fallbackId}`;
}

/**
 * `metadata` 列归一（A-56）。
 *
 * 官方 organization.metadata 声明 `type:"string"`，adapter 写前 `JSON.stringify`；
 * 列在 W6 迁移（0022）后为 text，迁移前为 jsonb，且旧自研写路径留下过对象形态。
 * 读侧统一容错：对象直用、JSON 文本解析、其它（含损坏值）视为空。
 * **禁止对字符串直接 spread**（会把 JSON 文本拆成下标键，造成不可逆损坏）。
 *
 * @param value - 列原始值
 * @returns metadata 对象副本
 */
function parseMetadata(value: unknown): Record<string, unknown> {
  const raw = typeof value === "string" ? parseJsonText(value) : value;
  const parsed = organizationMetadataSchema.safeParse(raw);
  return parsed.success ? { ...parsed.data } : {};
}

/** JSON 文本 → unknown（非法/损坏值返回 undefined，交由 schema 收敛为空对象） */
function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * 插件组织行 → DTO（description 从 metadata 提取）。
 *
 * @param row - 插件组织行
 * @param memberCount - member 表统计值
 * @returns DTO
 */
function toOrganization(row: PluginOrganization, memberCount: number): Organization {
  const description = parseMetadata(row.metadata).description;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: typeof description === "string" ? description : null,
    parentId: row.parentId ?? null,
    memberCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * 获取所有组织（含成员数）。
 *
 * @returns 组织 DTO 数组（按创建时间排序）
 */
export async function listOrganizations(): Promise<Organization[]> {
  const rows = await db
    .select({
      organization: organizationTable,
      memberCount: count(memberTable.id),
    })
    .from(organizationTable)
    .leftJoin(memberTable, eq(memberTable.organizationId, organizationTable.id))
    .groupBy(organizationTable.id)
    .orderBy(asc(organizationTable.createdAt));
  return rows.map((row) => toOrganization(row.organization, numberValue(row.memberCount)));
}

/**
 * 根据 ID 获取组织详情。
 *
 * @param id - 组织 ID
 * @returns 组织或 null
 */
export async function getOrganizationById(id: string): Promise<Organization | null> {
  const rows = await db
    .select({
      organization: organizationTable,
      memberCount: count(memberTable.id),
    })
    .from(organizationTable)
    .leftJoin(memberTable, eq(memberTable.organizationId, organizationTable.id))
    .where(eq(organizationTable.id, id))
    .groupBy(organizationTable.id)
    .limit(1);
  const row = rows[0];
  return row ? toOrganization(row.organization, row.memberCount) : null;
}

/**
 * 读取组织 metadata（更新时合并，避免覆盖其它扩展字段）。
 *
 * @param id - 组织 ID
 * @returns metadata 副本
 */
async function getOrganizationMetadata(id: string): Promise<Record<string, unknown>> {
  const rows = await db
    .select({ metadata: organizationTable.metadata })
    .from(organizationTable)
    .where(eq(organizationTable.id, id))
    .limit(1);
  return parseMetadata(rows[0]?.metadata);
}

/**
 * 管理员创建组织（官方 system action：自动写 owner member；A-02）。
 *
 * 不传会话头——`body.userId` 即组织 owner（裁决 9.1-2：operator 默认 owner）；
 * 传入 `initialAdminUserId` 时额外以 admin 身份加入该用户。
 *
 * @param actor - 操作者上下文（userId 即 owner 归属）
 * @param input - 创建入参
 * @returns 创建的组织（memberCount 为官方写入后的实际成员数）
 */
export async function createOrganization(
  actor: OrganizationActor,
  input: CreateOrgInput,
): Promise<Organization> {
  const slug = await createUniqueSlug(input.name, actor.userId);
  const metadata = input.description === undefined ? undefined : { description: input.description };
  const created = await orgApi.createOrganization({
    body: {
      name: input.name,
      slug,
      userId: actor.userId,
      ...(input.parentId ? { parentId: input.parentId } : {}),
      ...(metadata ? { metadata } : {}),
    },
  });
  if (!created) throw toOrganizationError(new Error("Failed to create organization"));

  if (input.initialAdminUserId && input.initialAdminUserId !== actor.userId) {
    await orgApi.addMember({
      body: {
        userId: input.initialAdminUserId,
        role: "admin",
        organizationId: created.id,
      },
    });
  }

  const organization = await getOrganizationById(created.id);
  if (!organization) throw toOrganizationError(new Error("Failed to read created organization"));
  return organization;
}

/**
 * 管理员更新组织（官方 `updateOrganization`；A-19）。
 *
 * metadata 先读后合并（description 之外的字段不丢失）。
 *
 * @param actor - 操作者上下文
 * @param id - 组织 ID
 * @param input - 更新字段
 * @returns 更新后的组织
 */
export async function updateOrganization(
  actor: OrganizationActor,
  id: string,
  input: UpdateOrgInput,
): Promise<Organization> {
  const existing = await getOrganizationById(id);
  if (!existing) throw toOrganizationError(new Error("Organization not found"));

  const metadata = await getOrganizationMetadata(id);
  if (input.description !== undefined) {
    if (input.description) metadata.description = input.description;
    else delete metadata.description;
  }

  await runAsOrganizationMember(actor, id, (credentials) =>
    orgApi.updateOrganization({
      body: {
        organizationId: id,
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
          metadata,
        },
      },
      ...credentials,
    }),
  );

  const updated = await getOrganizationById(id);
  if (!updated) throw toOrganizationError(new Error("Organization not found"));
  return updated;
}

/**
 * 管理员删除组织（官方 `deleteOrganization`；A-19）。
 *
 * - 官方端点按组织 RBAC 校验（仅 owner 具备 `organization:delete`），级联清理
 *   member / invitation（外键 CASCADE），并清空**调用者自己**的 active org；
 * - 其余成员会话的 `sessions.active_organization_id` 无外键约束、官方不清理，
 *   会留下幽灵组织，故删除后再清一次（幂等）。
 *
 * @param actor - 操作者上下文
 * @param id - 组织 ID
 */
export async function deleteOrganization(actor: OrganizationActor, id: string): Promise<void> {
  await runAsOrganizationMember(actor, id, (credentials) =>
    orgApi.deleteOrganization({
      body: { organizationId: id },
      ...credentials,
    }),
  );
  await clearActiveOrganizationSessions(id);
}

/**
 * 清理指向该组织的会话 active organization（删除后兜底，幂等）。
 *
 * @param organizationId - 组织 ID
 * @returns 被清理的会话行数
 */
export async function clearActiveOrganizationSessions(organizationId: string): Promise<number> {
  const cleared = await db
    .update(sessions)
    .set({ activeOrganizationId: null })
    .where(eq(sessions.activeOrganizationId, organizationId))
    .returning({ id: sessions.id });
  return cleared.length;
}

/**
 * 清理**指定成员**指向该组织的会话 active organization（A-20 组织会话一致性）。
 *
 * 官方 `removeMember` / `leave` 只清空**调用者当前会话**的
 * `activeOrganizationId`；同一用户的其它设备/浏览器会话仍指向已不再是其成员的组织
 * （无外键约束，官方不清理），后续组织端点会落到幽灵租户。本函数按
 * `organizationId + userId` 批量置空（幂等），供组织 `afterRemoveMember` 钩子与
 * 自行退出钩子调用。
 *
 * @param organizationId - 组织 ID（同时保持原组织不变，避免误清其它组织的 active org）
 * @param userId - 被移除 / 主动退出的用户 ID
 * @returns 被清理的会话行数
 */
export async function clearActiveOrganizationForMember(
  organizationId: string,
  userId: string,
): Promise<number> {
  const cleared = await db
    .update(sessions)
    .set({ activeOrganizationId: null })
    .where(and(eq(sessions.activeOrganizationId, organizationId), eq(sessions.userId, userId)))
    .returning({ id: sessions.id });
  return cleared.length;
}
