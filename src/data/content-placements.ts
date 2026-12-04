/**
 * 运营位数据访问层（拆分自 content.ts）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §5.1
 */
import "server-only";
import { and, asc, eq } from "drizzle-orm";

import type { PlacementDTO } from "@/data/content-types";
import { db } from "@/db";
import { placements, type Placement } from "@/db/schema/content";

/** 行 → DTO */
function toPlacementDTO(row: Placement): PlacementDTO {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    channel: row.channel,
    width: row.width,
    height: row.height,
    mediaModes: row.mediaModes,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
  };
}

// ─── 运营位 ─────────────────────────────────────────

/**
 * 运营位列表（预置 seed 只读，管理端下拉 / oRPC /admin/placements 数据源）。
 *
 * @returns 全部运营位（按 sort_order 升序）
 */
export async function listPlacements(): Promise<PlacementDTO[]> {
  const rows = await db.select().from(placements).orderBy(asc(placements.sortOrder));
  return rows.map(toPlacementDTO);
}

/**
 * 按 ID 读取运营位。
 *
 * @param id - 运营位 ID
 * @returns 运营位或 null
 */
export async function getPlacementById(id: string): Promise<PlacementDTO | null> {
  const [row] = await db.select().from(placements).where(eq(placements.id, id)).limit(1);
  return row ? toPlacementDTO(row) : null;
}

/**
 * 按编码读取运营位（公开 API 按 code 查询路径）。
 *
 * @param code - 运营位编码
 * @returns 运营位或 null
 */
export async function getPlacementByCode(code: string): Promise<PlacementDTO | null> {
  // 公开路径：仅返回启用运营位（停用即内容整体下架；OCR medium）
  const [row] = await db
    .select()
    .from(placements)
    .where(and(eq(placements.code, code), eq(placements.isActive, true)))
    .limit(1);
  return row ? toPlacementDTO(row) : null;
}
