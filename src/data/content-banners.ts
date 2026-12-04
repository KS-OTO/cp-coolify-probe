/**
 * Banner 数据访问层（拆分自 content.ts）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §5.1
 */
import "server-only";
import { and, asc, count, desc, eq, ilike } from "drizzle-orm";

import { nanoid } from "nanoid";

import { getPlacementById } from "@/data/content-placements";
import type {
  BannerAdminDTO,
  BannerPublicDTO,
  BannerWriteInput,
  ContentQuery,
  PageResult,
} from "@/data/content-types";
import { db } from "@/db";
import {
  banners,
  placements,
  type Banner,
  type ContentChannel,
  type Placement,
} from "@/db/schema/content";
import { computeDisplayStatus } from "@/lib/content/consumption";
import {
  consumableContentSqlWhere,
  placementSqlWhere,
  sqlChannelsContains,
  statusSqlWhere,
} from "@/lib/content/consumption-sql";

/** 行 → 公开 DTO */
function toBannerPublicDTO(
  banner: Banner,
  placement: Pick<Placement, "code" | "width" | "height" | "mediaModes"> | null,
): BannerPublicDTO {
  return {
    id: banner.id,
    title: banner.title,
    imageUrl: banner.imageUrl,
    mediaUrl: banner.mediaUrl,
    mediaType: banner.mediaType,
    linkType: banner.linkType,
    linkValue: banner.linkValue,
    linkTarget: banner.linkTarget,
    placement: {
      code: placement?.code ?? "",
      width: placement?.width ?? 0,
      height: placement?.height ?? 0,
      mediaModes: placement?.mediaModes ?? "image",
    },
  };
}

/** 行 → 管理端 DTO */
function toBannerAdminDTO(
  banner: Banner,
  placement: Pick<Placement, "code" | "width" | "height" | "mediaModes"> | null,
  now: Date,
): BannerAdminDTO {
  return {
    ...toBannerPublicDTO(banner, placement),
    placementId: banner.placementId,
    channels: banner.channels,
    visibleToRoles: banner.visibleToRoles,
    sortOrder: banner.sortOrder,
    isActive: banner.isActive,
    startsAt: banner.startsAt?.toISOString() ?? null,
    endsAt: banner.endsAt?.toISOString() ?? null,
    status: computeDisplayStatus(banner, now),
    createdAt: banner.createdAt.toISOString(),
  };
}

// ─── Banner 公开读取（网页端 SSR / 公开 API）────────

/**
 * 可见 Banner 列表（消费范围谓词 + 运营位谓词 + 指定运营位，SQL 层过滤）。
 *
 * @param channel - 请求方渠道（web=网页端 SSR；api=公开 API）
 * @param roles - 当前用户角色名数组（null=匿名）
 * @param now - 判定时刻
 * @param placementId - 运营位 ID（必填；网页端传运营位主键，API 端由 code 解析后传入）
 * @returns 按 sort_order 升序的公开 Banner DTO
 */
export async function listVisibleBanners(
  channel: ContentChannel,
  roles: string[] | null,
  now: Date,
  placementId: string,
): Promise<BannerPublicDTO[]> {
  const rows = await db
    .select()
    .from(banners)
    .leftJoin(placements, eq(banners.placementId, placements.id))
    .where(
      and(
        consumableContentSqlWhere(
          channel,
          roles,
          now,
          banners.isActive,
          banners.startsAt,
          banners.endsAt,
          banners.channels,
          banners.visibleToRoles,
        ),
        placementSqlWhere(channel, placements.isActive, placements.channel),
        eq(banners.placementId, placementId),
      ),
    )
    .orderBy(asc(banners.sortOrder), desc(banners.createdAt));
  return rows.map(({ banners: banner, placements: placement }) =>
    toBannerPublicDTO(banner, placement),
  );
}

// ─── Banner 管理（Admin）────────────────────────────

/** 转义 ilike 通配符（% _ \），防搜索语义放大 */
function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (ch) => "\\" + ch);
}

/** admin 列表筛选组合（status 四态 SQL 谓词 + search + channel + placementId） */
function buildBannerQuery(where: ContentQuery, now: Date) {
  const conditions = [
    statusSqlWhere(where.status ?? "all", now, banners.isActive, banners.startsAt, banners.endsAt),
    where.search ? ilike(banners.title, `%${escapeLike(where.search)}%`) : undefined,
    where.channel ? sqlChannelsContains(banners.channels, where.channel) : undefined,
    where.placementId ? eq(banners.placementId, where.placementId) : undefined,
  ].filter(Boolean);
  return conditions.length > 0 ? and(...conditions) : undefined;
}

/**
 * 管理端 Banner 分页列表（含派生状态与运营位信息）。
 *
 * @param where - 筛选入参（已解析）
 * @param now - 判定时刻（注入可测）
 * @returns 分页结果
 */
export async function listBanners(
  where: ContentQuery,
  now: Date,
): Promise<PageResult<BannerAdminDTO>> {
  const conditions = buildBannerQuery(where, now);
  const [rows, totalRow] = await Promise.all([
    db
      .select()
      .from(banners)
      .leftJoin(placements, eq(banners.placementId, placements.id))
      .where(conditions)
      .orderBy(asc(banners.sortOrder), desc(banners.createdAt))
      .limit(where.pageSize)
      .offset((where.page - 1) * where.pageSize),
    db.select({ value: count() }).from(banners).where(conditions),
  ]);
  return {
    items: rows.map(({ banners: banner, placements: placement }) =>
      toBannerAdminDTO(banner, placement, now),
    ),
    total: totalRow?.[0]?.value ?? 0,
    page: where.page,
    pageSize: where.pageSize,
  };
}

/**
 * 按 ID 读取 Banner（管理端）。
 *
 * @param id - Banner ID
 * @param now - 判定时刻
 * @returns 管理端 DTO 或 null
 */
export async function getBannerById(id: string, now: Date): Promise<BannerAdminDTO | null> {
  const [row] = await db
    .select()
    .from(banners)
    .leftJoin(placements, eq(banners.placementId, placements.id))
    .where(eq(banners.id, id))
    .limit(1);
  if (!row) return null;
  return toBannerAdminDTO(row.banners, row.placements, now);
}

/**
 * 创建 Banner。
 *
 * @param input - 写入入参（已 zod 校验 + 运营位一致性校验）
 * @param createdBy - 操作人 ID
 * @param now - 判定时刻
 * @returns 创建后管理端 DTO
 */
export async function createBanner(
  input: BannerWriteInput,
  createdBy: string | undefined,
  now: Date,
): Promise<BannerAdminDTO> {
  const [row] = await db
    .insert(banners)
    .values({
      id: nanoid(21),
      title: input.title,
      placementId: input.placementId,
      imageUrl: input.imageUrl,
      mediaUrl: input.mediaUrl,
      mediaType: input.mediaType,
      linkType: input.linkType,
      linkValue: input.linkValue,
      linkTarget: input.linkTarget,
      channels: input.channels,
      visibleToRoles: input.visibleToRoles,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      createdBy: createdBy ?? null,
    })
    .returning();
  if (!row) throw new Error("Banner not found");
  const placement = await getPlacementById(row.placementId);
  return toBannerAdminDTO(row, placement, now);
}

/**
 * 更新 Banner（不存在抛错）。
 *
 * @param id - Banner ID
 * @param input - 写入入参（已 zod 校验 + 运营位一致性校验）
 * @param now - 判定时刻
 * @returns 更新后管理端 DTO
 * @throws Error - Banner 不存在
 */
export async function updateBanner(
  id: string,
  input: BannerWriteInput,
  now: Date,
): Promise<BannerAdminDTO> {
  const [row] = await db
    .update(banners)
    .set({
      title: input.title,
      placementId: input.placementId,
      imageUrl: input.imageUrl,
      mediaUrl: input.mediaUrl,
      mediaType: input.mediaType,
      linkType: input.linkType,
      linkValue: input.linkValue,
      linkTarget: input.linkTarget,
      channels: input.channels,
      visibleToRoles: input.visibleToRoles,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      updatedAt: new Date(),
    })
    .where(eq(banners.id, id))
    .returning();
  if (!row) throw new Error("Banner not found");
  const placement = await getPlacementById(row.placementId);
  return toBannerAdminDTO(row, placement, now);
}

/**
 * 删除 Banner（物理删除；无引用约束）。
 *
 * @param id - Banner ID
 * @returns 是否删除成功
 */
export async function deleteBanner(id: string): Promise<boolean> {
  const rows = await db.delete(banners).where(eq(banners.id, id)).returning({ id: banners.id });
  return rows.length > 0;
}

/**
 * 启停 Banner（审计 operationType=UPDATE）。
 *
 * @param id - Banner ID
 * @param isActive - 目标状态
 * @param now - 判定时刻
 * @returns 更新后管理端 DTO
 * @throws Error - Banner 不存在
 */
export async function toggleBannerActive(
  id: string,
  isActive: boolean,
  now: Date,
): Promise<BannerAdminDTO> {
  const [row] = await db
    .update(banners)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(banners.id, id))
    .returning();
  if (!row) throw new Error("Banner not found");
  const placement = await getPlacementById(row.placementId);
  return toBannerAdminDTO(row, placement, now);
}
