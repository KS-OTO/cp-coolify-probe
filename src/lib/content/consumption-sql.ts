/**
 * 内容运营 SQL 谓词片段（server-only，S2 接缝）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §4.2 映射表 / §5.1.1
 *
 * - 与 src/lib/content/consumption.ts 纯函数行为同源（S1/S2 同一测试矩阵对齐）
 * - DAL 查询组合使用：内容谓词 + 运营位谓词（banner join placements）
 */
import "server-only";
import {
  and,
  eq,
  gt,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";

import type { ContentChannel } from "@/db/schema/content";

/** 筛选状态（与 ContentQuerySchema.status 一致） */
export type ContentStatusFilter = "all" | "inactive" | "upcoming" | "active" | "expired";

/**
 * 派生状态 → SQL 谓词（唯一权威映射，S2-06）。
 *
 * - 已停用：is_active = false
 * - 未开始：is_active 且 starts_at > now
 * - 展示中：is_active 且 (starts_at 空或 ≤ now) 且 (ends_at 空或 > now)
 * - 已结束：is_active 且 ends_at ≤ now（ends_at 开区间）
 *
 * @param status - 筛选状态（all 返回 undefined）
 * @param now - 判定时刻
 * @param isActiveCol - is_active 列
 * @param startsAtCol - starts_at 列
 * @param endsAtCol - ends_at 列
 * @returns SQL 条件或 undefined（all）
 */
export function statusSqlWhere(
  status: ContentStatusFilter,
  now: Date,
  isActiveCol: SQLWrapper,
  startsAtCol: SQLWrapper,
  endsAtCol: SQLWrapper,
): SQL | undefined {
  const cases: Record<ContentStatusFilter, () => SQL | undefined> = {
    all: () => undefined,
    inactive: () => eq(isActiveCol, false),
    upcoming: () => and(eq(isActiveCol, true), isNotNull(startsAtCol), gt(startsAtCol, now)),
    expired: () => and(eq(isActiveCol, true), isNotNull(endsAtCol), lte(endsAtCol, now)),
    active: () =>
      and(
        eq(isActiveCol, true),
        or(isNull(startsAtCol), lte(startsAtCol, now)),
        or(isNull(endsAtCol), gt(endsAtCol, now)),
      ),
  };
  return cases[status]();
}

/**
 * 内容自身消费谓词（与 isConsumable 纯函数同源）：
 *
 * is_active = true 且 时间窗覆盖 now 且 channels @> [channel]
 * 且 (visible_to_roles IS NULL 或 roles 交集非空)
 *
 * @param channel - 请求方渠道
 * @param roles - 当前用户角色名数组（null/空=匿名，仅匹配公开内容）
 * @param now - 判定时刻
 * @param isActiveCol - is_active 列
 * @param startsAtCol - starts_at 列
 * @param endsAtCol - ends_at 列
 * @param channelsCol - channels jsonb 列
 * @param visibleToRolesCol - visible_to_roles jsonb 列
 * @returns SQL 条件
 */
export function consumableContentSqlWhere(
  channel: ContentChannel,
  roles: string[] | null,
  now: Date,
  isActiveCol: SQLWrapper,
  startsAtCol: SQLWrapper,
  endsAtCol: SQLWrapper,
  channelsCol: SQLWrapper,
  visibleToRolesCol: SQLWrapper,
): SQL {
  const windowCond = and(
    eq(isActiveCol, true),
    or(isNull(startsAtCol), lte(startsAtCol, now)),
    or(isNull(endsAtCol), gt(endsAtCol, now)),
  );
  const channelCond = sql`${channelsCol} @> ${JSON.stringify([channel])}::jsonb`;
  const roleCond =
    roles && roles.length > 0
      ? or(
          isNull(visibleToRolesCol),
          sql`${visibleToRolesCol} ?| ${toPgArrayLiteral(roles)}::text[]`,
        )
      : isNull(visibleToRolesCol);
  return and(windowCond, channelCond, roleCond)!;
}

/** PG 数组字面量转义：双引号与反斜杠均需处理（OCR medium） */
const escapePgArrayElement = (role: string): string =>
  role.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/** 角色名数组 → PostgreSQL 数组字面量（?| 需 text[]；drizzle 直接传数组会序列化错误） */
function toPgArrayLiteral(roles: string[]): string {
  return `{${roles.map((role) => `"${escapePgArrayElement(role)}"`).join(",")}}`;
}

/**
 * 运营位谓词（Banner 消费场景）：运营位启用且渠道与请求方一致。
 *
 * @param channel - 请求方渠道
 * @param isActiveCol - placements.is_active 列
 * @param channelCol - placements.channel 列
 * @returns SQL 条件
 */
export function placementSqlWhere(
  channel: ContentChannel,
  isActiveCol: SQLWrapper,
  channelCol: SQLWrapper,
): SQL {
  return and(eq(isActiveCol, true), eq(channelCol, channel))!;
}

/** channels jsonb 包含渠道（消费谓词同款表达式） */
export function sqlChannelsContains(col: SQLWrapper, channel: ContentChannel): SQL {
  return sql`${col} @> ${JSON.stringify([channel])}::jsonb`;
}
