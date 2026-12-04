/**
 * 个人工作台 Server Actions — 薄壳（W13-c B1）。
 *
 * 此前 dashboard 统计卡硬编码 0、最近活动展示 mock 假条目——本 action
 * 返回用户自有真实数据（登录日志/会话/通知），口径与审计页同源。
 *
 * W13-c 盘点结论（contracts 复核）：本文件两个 action 均为 **keep-internal**
 * （无对应 REST 面，保留 DAL 直调现状，与 users.ts adminResetPassword 同形态）：
 *
 * - getMyDashboardOverview：契约树无「个人工作台概览」端点——users.dashboard
 *   为 Admin 统计（users.view，Admin 专属），audit.loginLogs 为管理员审计面，
 *   均不承接"用户自有登录次数/活跃会话/未读通知"组合。新增契约超出本批次
 *   （禁止改 contracts/procedures），故 keep-internal。
 * - getRecentAnnouncements：公开公告端点 content.announcements.list 硬编码
 *   channel="api" + visibleToRoles=null（匿名 APP 消费面），无法表达工作台
 *   所需的 web 渠道 + 会话角色过滤（契约入参仅 page/pageSize），语义不匹配，
 *   故 keep-internal。
 */
"use server";

import { listPublicAnnouncements } from "@/data/content-announcements";
import { getUserDashboardOverview, listRecentLoginLogs } from "@/data/profile";
import { requireUserWithSession } from "@/lib/auth/guards";
import { getUserRole } from "@/lib/auth/session-user";

import type { ActionResult } from "./action-result";

/**
 * 获取当前用户工作台概览（登录次数/活跃会话/未读通知 + 最近 5 条登录活动）。
 *
 * keep-internal（W13-c B1）：契约树无对应 procedure（users.dashboard 为 Admin
 * 统计、audit.loginLogs 为管理员审计面，均不承接个人概览组合），保留
 * requireUserWithSession + DAL 直调现状。
 *
 * @returns 操作结果（含统计与活动）
 */
export async function getMyDashboardOverview(): Promise<ActionResult> {
  const guard = await requireUserWithSession();
  if (!guard.ok) return guard;

  try {
    const [stats, activities] = await Promise.all([
      getUserDashboardOverview(guard.session.user.id),
      listRecentLoginLogs(guard.session.user.id, 5),
    ]);
    return { ok: true, data: { stats, activities } };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "查询失败" } };
  }
}

/**
 * 获取当前用户可见的最近公告（工作台"最新公告"卡，#8 体验审查）。
 *
 * keep-internal（W13-c B1）：公开端点 content.announcements.list 硬编码
 * channel="api" + roles=null，无法表达 web 渠道 + 会话角色过滤（契约入参仅
 * page/pageSize），语义不匹配，保留 listPublicAnnouncements 直调现状。
 *
 * 复用公开公告列表数据源：web 渠道 + 会话角色过滤（服务端），pageSize=5。
 * 公告为增强信息：失败不阻断工作台主流程，返回 ok:false 由前端降级隐藏。
 *
 * @returns 最近 5 条公告（AnnouncementPublicListItem）或错误
 */
export async function getRecentAnnouncements(): Promise<ActionResult> {
  const guard = await requireUserWithSession();
  if (!guard.ok) return guard;

  try {
    const roles = [getUserRole(guard.session.user)].filter((r): r is string => Boolean(r));
    const page = await listPublicAnnouncements("web", roles, new Date(), 1, 5);
    return { ok: true, data: page.items };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "查询失败" } };
  }
}
