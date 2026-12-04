/**
 * 内容运营消费范围与展示状态纯函数（S1 接缝，唯一权威）。
 *
 * 需求文档：docs/requirements/banner-announcement-management.md §4.1 / §5.1.1
 *
 * - 本模块为纯函数（无 server-only / 无 I/O），供 admin 列表、公开网页、
 *   公开 API、测试四处同源消费
 * - SQL 谓词版本见 src/lib/content/consumption-sql.ts（server-only），
 *   行为由 S1/S2 同一测试矩阵对齐
 */
import type { ContentChannel } from "@/db/schema/content";

/** 派生展示状态（不落库） */
export type DisplayStatus = "inactive" | "upcoming" | "active" | "expired";

/** 消费上下文（now/roles 由调用方注入，保证可测性） */
export interface ConsumptionContext {
  /** 请求方渠道（web=本系统网页端 / api=对外 API） */
  channel: ContentChannel;
  /** 当前用户角色名数组；null=匿名 */
  roles: string[] | null;
  /** 判定时刻 */
  now: Date;
}

/** 运营位维度（Banner 场景；公告无运营位） */
export interface PlacementDim {
  /** 运营位所属渠道 */
  channel: ContentChannel;
  /** 运营位是否启用 */
  isActive: boolean;
}

/** 内容物消费范围最小形状（banner/announcement 行均满足） */
export interface ContentWindow {
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  channels: ContentChannel[];
  visibleToRoles: string[] | null;
}

/** 网络质量形状（navigator.connection 子集） */
export interface NetworkQuality {
  /** effectiveType：slow-2g / 2g / 3g / 4g；undefined=浏览器不支持 */
  effectiveType?: string | undefined;
  /** 省流模式 */
  saveData?: boolean | undefined;
}

/**
 * 派生展示状态：已停用 > 未开始 > 展示中 > 已结束。
 *
 * - is_active=false 优先判定为已停用
 * - starts_at 闭区间（等于 now 算展示中）
 * - ends_at 开区间（等于 now 算已结束）
 *
 * @param row - 内容物消费范围字段
 * @param now - 判定时刻（调用方注入）
 * @returns 派生状态
 */
export function computeDisplayStatus(row: ContentWindow, now: Date): DisplayStatus {
  if (!row.isActive) return "inactive";
  if (row.startsAt && row.startsAt > now) return "upcoming";
  if (row.endsAt && row.endsAt <= now) return "expired";
  return "active";
}

/**
 * 消费判定（唯一权威谓词）：
 *
 * 可见 = isActive 且 时间窗覆盖 now 且 ctx.channel ∈ channels
 *        且（visibleToRoles=null 或 ctx.roles 与 visibleToRoles 交集非空）
 *        且（无运营位 或（运营位启用 且 运营位渠道=ctx.channel））
 *
 * @param content - 内容物消费范围字段
 * @param ctx - 消费上下文
 * @param placement - 运营位维度（Banner 场景传入；公告不传）
 * @returns 是否可被该上下文消费
 */
export function isConsumable(
  content: ContentWindow,
  ctx: ConsumptionContext,
  placement?: PlacementDim,
): boolean {
  if (!content.isActive) return false;
  if (content.startsAt && content.startsAt > ctx.now) return false;
  if (content.endsAt && content.endsAt <= ctx.now) return false;
  if (!content.channels.includes(ctx.channel)) return false;
  if (!isRoleVisible(content.visibleToRoles, ctx.roles)) return false;
  if (placement && !isPlacementConsumable(placement, ctx.channel)) return false;
  return true;
}

/** 角色可见性判定（visibleToRoles=null 全部可见；数组需与 ctx.roles 交集非空） */
function isRoleVisible(visibleToRoles: string[] | null, roles: string[] | null): boolean {
  if (visibleToRoles === null) return true;
  if (!roles) return false;
  // react-doctor：交集判定用 Set 替代循环内数组扫描
  const roleSet = new Set(roles);
  return visibleToRoles.some((role) => roleSet.has(role));
}

/** 运营位维度判定（启用且渠道一致） */
function isPlacementConsumable(placement: PlacementDim, channel: ContentChannel): boolean {
  return placement.isActive && placement.channel === channel;
}

/**
 * 动态媒体加载判定（网络降级，US-19 / S1-10）。
 *
 * - 省流模式（saveData）→ 不加载视频（静态图兜底）
 * - effectiveType 为 2g/3g 级 → 不加载视频
 * - 浏览器不支持 connection API（undefined）→ 尝试加载（onError 兜底静态图）
 *
 * @param network - 网络质量（navigator.connection 子集）
 * @returns 是否应尝试加载动态媒体
 */
export function shouldUseVideo(network: NetworkQuality): boolean {
  if (network.saveData) return false;
  const effectiveType = network.effectiveType;
  if (effectiveType === undefined) return true;
  return effectiveType === "4g";
}
