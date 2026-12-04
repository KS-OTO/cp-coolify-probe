/**
 * 公告数据访问层（拆分自 content.ts）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §5.1
 */
import "server-only";
import { and, count, desc, eq, ilike } from "drizzle-orm";

import { nanoid } from "nanoid";

import type {
  AnnouncementAdminDTO,
  AnnouncementPublicDetail,
  AnnouncementPublicListItem,
  AnnouncementWriteInput,
  ContentQuery,
  PageResult,
} from "@/data/content-types";
import { db } from "@/db";
import {
  announcements,
  banners,
  type Announcement,
  type ContentChannel,
} from "@/db/schema/content";
import { computeDisplayStatus } from "@/lib/content/consumption";
import {
  consumableContentSqlWhere,
  sqlChannelsContains,
  statusSqlWhere,
} from "@/lib/content/consumption-sql";

/** 行 → 公开列表项 */
function toAnnouncementListItem(announcement: Announcement): AnnouncementPublicListItem {
  return {
    id: announcement.id,
    title: announcement.title,
    contentType: announcement.contentType,
    alertVariant: announcement.alertVariant,
    isPinned: announcement.isPinned,
    createdAt: announcement.createdAt.toISOString(),
  };
}

/** 行 → 管理端 DTO */
function toAnnouncementAdminDTO(announcement: Announcement, now: Date): AnnouncementAdminDTO {
  return {
    ...toAnnouncementListItem(announcement),
    content: announcement.content,
    channels: announcement.channels,
    visibleToRoles: announcement.visibleToRoles,
    isActive: announcement.isActive,
    startsAt: announcement.startsAt?.toISOString() ?? null,
    endsAt: announcement.endsAt?.toISOString() ?? null,
    status: computeDisplayStatus(announcement, now),
  };
}

/** 管理端公告列表 DTO（列表投影不含正文，详情/编辑回填走 getAnnouncementById） */
export type AnnouncementAdminListDTO = Omit<AnnouncementAdminDTO, "content">;

/**
 * 管理端列表查询列（显式排除 content）。
 *
 * 列表项不含正文：显式投影避免整行读取 rich HTML 大字段（列表仅需元数据）。
 */
const announcementAdminListColumns = {
  id: announcements.id,
  title: announcements.title,
  contentType: announcements.contentType,
  alertVariant: announcements.alertVariant,
  isPinned: announcements.isPinned,
  channels: announcements.channels,
  visibleToRoles: announcements.visibleToRoles,
  isActive: announcements.isActive,
  startsAt: announcements.startsAt,
  endsAt: announcements.endsAt,
  createdAt: announcements.createdAt,
} as const;

/** 管理端列表投影行（与查询列一一对应） */
type AnnouncementAdminListRow = Pick<Announcement, keyof typeof announcementAdminListColumns>;

/** 列表投影行 → 管理端列表 DTO（不含正文） */
function toAnnouncementAdminListDTO(
  announcement: AnnouncementAdminListRow,
  now: Date,
): AnnouncementAdminListDTO {
  return {
    id: announcement.id,
    title: announcement.title,
    contentType: announcement.contentType,
    alertVariant: announcement.alertVariant,
    isPinned: announcement.isPinned,
    createdAt: announcement.createdAt.toISOString(),
    channels: announcement.channels,
    visibleToRoles: announcement.visibleToRoles,
    isActive: announcement.isActive,
    startsAt: announcement.startsAt?.toISOString() ?? null,
    endsAt: announcement.endsAt?.toISOString() ?? null,
    status: computeDisplayStatus(announcement, now),
  };
}

// ─── 公告公开读取 ───────────────────────────────────

/**
 * 公告条数据（最新一条展示中公告，置顶优先）。
 *
 * @param channel - 请求方渠道
 * @param roles - 当前用户角色名数组（null=匿名）
 * @param now - 判定时刻
 * @returns 公告列表项或 null（无可见公告）
 */
export async function getBarAnnouncement(
  channel: ContentChannel,
  roles: string[] | null,
  now: Date,
): Promise<AnnouncementPublicListItem | null> {
  const [row] = await db
    .select()
    .from(announcements)
    .where(
      consumableContentSqlWhere(
        channel,
        roles,
        now,
        announcements.isActive,
        announcements.startsAt,
        announcements.endsAt,
        announcements.channels,
        announcements.visibleToRoles,
      ),
    )
    .orderBy(desc(announcements.isPinned), desc(announcements.createdAt))
    .limit(1);
  return row ? toAnnouncementListItem(row) : null;
}

/**
 * 公开公告分页列表（不含正文，置顶优先、时间倒序）。
 *
 * @param channel - 请求方渠道
 * @param roles - 当前用户角色名数组（null=匿名）
 * @param now - 判定时刻
 * @param page - 页码（从 1 开始）
 * @param pageSize - 每页条数
 * @returns 分页结果
 */
export async function listPublicAnnouncements(
  channel: ContentChannel,
  roles: string[] | null,
  now: Date,
  page: number,
  pageSize: number,
): Promise<PageResult<AnnouncementPublicListItem>> {
  const where = consumableContentSqlWhere(
    channel,
    roles,
    now,
    announcements.isActive,
    announcements.startsAt,
    announcements.endsAt,
    announcements.channels,
    announcements.visibleToRoles,
  );
  const [rows, totalRow] = await Promise.all([
    db
      .select()
      .from(announcements)
      .where(where)
      .orderBy(desc(announcements.isPinned), desc(announcements.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ value: count() }).from(announcements).where(where),
  ]);
  return {
    items: rows.map(toAnnouncementListItem),
    total: totalRow?.[0]?.value ?? 0,
    page,
    pageSize,
  };
}

/**
 * 公开公告详情（不存在或非展示中 → null，procedure 层转 404）。
 *
 * @param id - 公告 ID
 * @param channel - 请求方渠道
 * @param roles - 当前用户角色名数组（null=匿名）
 * @param now - 判定时刻
 * @returns 详情 DTO 或 null
 */
export async function getPublicAnnouncement(
  id: string,
  channel: ContentChannel,
  roles: string[] | null,
  now: Date,
): Promise<AnnouncementPublicDetail | null> {
  const [row] = await db
    .select()
    .from(announcements)
    .where(
      and(
        eq(announcements.id, id),
        consumableContentSqlWhere(
          channel,
          roles,
          now,
          announcements.isActive,
          announcements.startsAt,
          announcements.endsAt,
          announcements.channels,
          announcements.visibleToRoles,
        ),
      ),
    )
    .limit(1);
  return row ? { ...toAnnouncementListItem(row), content: row.content } : null;
}

// ─── 公告管理（Admin）───────────────────────────────

/** 转义 ilike 通配符（% _ \），防搜索语义放大 */
function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (ch) => "\\" + ch);
}

/** admin 列表筛选组合（status 四态 SQL 谓词 + search + channel + contentType） */
function buildAnnouncementQuery(where: ContentQuery, now: Date) {
  const conditions = [
    statusSqlWhere(
      where.status ?? "all",
      now,
      announcements.isActive,
      announcements.startsAt,
      announcements.endsAt,
    ),
    where.search ? ilike(announcements.title, `%${escapeLike(where.search)}%`) : undefined,
    where.channel ? sqlChannelsContains(announcements.channels, where.channel) : undefined,
    where.contentType ? eq(announcements.contentType, where.contentType) : undefined,
  ].filter(Boolean);
  return conditions.length > 0 ? and(...conditions) : undefined;
}

/**
 * 管理端公告分页列表。
 *
 * 列表项不含正文：查询显式投影 `announcementAdminListColumns`（排除 content），
 * 输出契约与 `announcementAdminListItemSchema` 一致。
 *
 * @param where - 筛选入参（已解析）
 * @param now - 判定时刻
 * @returns 分页结果
 */
export async function listAnnouncements(
  where: ContentQuery,
  now: Date,
): Promise<PageResult<AnnouncementAdminListDTO>> {
  const conditions = buildAnnouncementQuery(where, now);
  const [rows, totalRow] = await Promise.all([
    db
      .select(announcementAdminListColumns)
      .from(announcements)
      .where(conditions)
      .orderBy(desc(announcements.isPinned), desc(announcements.createdAt))
      .limit(where.pageSize)
      .offset((where.page - 1) * where.pageSize),
    db.select({ value: count() }).from(announcements).where(conditions),
  ]);
  return {
    items: rows.map((row) => toAnnouncementAdminListDTO(row, now)),
    total: totalRow?.[0]?.value ?? 0,
    page: where.page,
    pageSize: where.pageSize,
  };
}

/**
 * 公告下拉选项（Banner 表单公告跳转选择器；仅 is_active=true 的全部记录）。
 *
 * @returns { id, title } 列表（按时间倒序）
 */
export async function listAnnouncementOptions(
  now: Date,
): Promise<Array<{ id: string; title: string }>> {
  const rows = await db
    .select({ id: announcements.id, title: announcements.title })
    .from(announcements)
    // 下拉仅提供当前可消费公告（is_active + 展示窗口 + web 渠道；OCR medium）
    .where(
      consumableContentSqlWhere(
        "web",
        null,
        now,
        announcements.isActive,
        announcements.startsAt,
        announcements.endsAt,
        announcements.channels,
        announcements.visibleToRoles,
      ),
    )
    .orderBy(desc(announcements.createdAt));
  return rows;
}

/**
 * 按 ID 读取公告（管理端，含非展示中）。
 *
 * @param id - 公告 ID
 * @param now - 判定时刻
 * @returns 管理端 DTO 或 null
 */
export async function getAnnouncementById(
  id: string,
  now: Date,
): Promise<AnnouncementAdminDTO | null> {
  const [row] = await db.select().from(announcements).where(eq(announcements.id, id)).limit(1);
  return row ? toAnnouncementAdminDTO(row, now) : null;
}

/**
 * 公告是否被 Banner 引用（link_type=announcement）。
 *
 * @param id - 公告 ID
 * @returns 是否被引用
 */
export async function isAnnouncementReferenced(id: string): Promise<boolean> {
  // 存在性判断：limit 1 即可，避免全表 count（OCR performance）
  const [row] = await db
    .select({ value: count() })
    .from(banners)
    .where(and(eq(banners.linkType, "announcement"), eq(banners.linkValue, id)))
    .limit(1);
  return (row?.value ?? 0) > 0;
}

/**
 * 创建公告（content 已 sanitize）。
 *
 * @param input - 写入入参（已 zod 校验 + sanitize）
 * @param createdBy - 操作人 ID
 * @param now - 判定时刻
 * @returns 创建后管理端 DTO
 */
export async function createAnnouncement(
  input: AnnouncementWriteInput,
  createdBy: string | undefined,
  now: Date,
): Promise<AnnouncementAdminDTO> {
  const [row] = await db
    .insert(announcements)
    .values({
      id: nanoid(21),
      title: input.title,
      contentType: input.contentType,
      content: input.content,
      alertVariant: input.alertVariant,
      isPinned: input.isPinned,
      channels: input.channels,
      visibleToRoles: input.visibleToRoles,
      isActive: input.isActive,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      createdBy: createdBy ?? null,
    })
    .returning();
  if (!row) throw new Error("Announcement not found");
  return toAnnouncementAdminDTO(row, now);
}

/**
 * 更新公告（不存在抛错；content 已 sanitize）。
 *
 * @param id - 公告 ID
 * @param input - 写入入参（已 zod 校验 + sanitize）
 * @param now - 判定时刻
 * @returns 更新后管理端 DTO
 * @throws Error - 公告不存在
 */
export async function updateAnnouncement(
  id: string,
  input: AnnouncementWriteInput,
  now: Date,
): Promise<AnnouncementAdminDTO> {
  const [row] = await db
    .update(announcements)
    .set({
      title: input.title,
      contentType: input.contentType,
      content: input.content,
      alertVariant: input.alertVariant,
      isPinned: input.isPinned,
      channels: input.channels,
      visibleToRoles: input.visibleToRoles,
      isActive: input.isActive,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      updatedAt: new Date(),
    })
    .where(eq(announcements.id, id))
    .returning();
  if (!row) throw new Error("Announcement not found");
  return toAnnouncementAdminDTO(row, now);
}

/**
 * 启停公告（审计 operationType=UPDATE）。
 *
 * @param id - 公告 ID
 * @param isActive - 目标状态
 * @param now - 判定时刻
 * @returns 更新后管理端 DTO
 * @throws Error - 公告不存在
 */
export async function toggleAnnouncementActive(
  id: string,
  isActive: boolean,
  now: Date,
): Promise<AnnouncementAdminDTO> {
  const [row] = await db
    .update(announcements)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(announcements.id, id))
    .returning();
  if (!row) throw new Error("Announcement not found");
  return toAnnouncementAdminDTO(row, now);
}

/**
 * 删除公告（被 Banner 引用由 Action 层拦截；物理删除）。
 *
 * @param id - 公告 ID
 * @returns 是否删除成功
 */
export async function deleteAnnouncement(id: string): Promise<boolean> {
  const rows = await db
    .delete(announcements)
    .where(eq(announcements.id, id))
    .returning({ id: announcements.id });
  return rows.length > 0;
}
