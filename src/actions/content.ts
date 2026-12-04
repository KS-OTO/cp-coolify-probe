/**
 * 管理员内容运营 Server Actions（Banner / 公告 / 运营位）— 薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/content.ts：鉴权（authMiddleware）、
 * 权限（requirePermission("content.manage")）、校验（contract input schema +
 * validateBannerWrite 同源校验）、sanitize（rich 正文）、审计
 * （auditWriteMiddleware）全部由 procedure 中间件链接管，本文件只做：
 *
 * - 入参透传 / 形状映射（UI 旧签名 id + 全量表单 → 契约 PATCH { id, ...fields }）
 * - ORPCError → ActionResult 错误码映射
 *
 * 错误映射表：UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / BAD_REQUEST /
 * VALIDATION_ERROR / RATE_LIMITED 原样透传，其余 ORPCError 归一 INTERNAL_ERROR。
 *
 * 例外：adminListAnnouncementOptions 为 keep-internal（无 REST 面），保留
 * DAL 直调 + requireAdmin 现状。
 */
"use server";

import { listAnnouncementOptions } from "@/data/content";
import { serverClient } from "@/lib/api/orpc.server";
import { requireAdmin } from "@/lib/auth/guards";
import { contractInput } from "@/lib/contract/input";

import { toActionResult, type ActionResult } from "./action-result";

/**
 * 管理员：Banner 分页列表（薄壳：serverClient.content.banners.admin.list）。
 *
 * @param input - 分页/筛选入参（契约 ContentQuerySchema 校验接管）
 * @returns 分页结果或错误
 */
export async function adminListBanners(input: unknown): Promise<ActionResult> {
  try {
    // 入参透传（契约 ContentQuerySchema 校验接管；coerce 兼容 query 形状）
    const data = await serverClient.content.banners.admin.list(
      contractInput<Parameters<typeof serverClient.content.banners.admin.list>[0]>(input),
    );
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员：创建 Banner（薄壳：serverClient.content.banners.admin.create）。
 *
 * 运营位一致性/公告链接校验与审计均由 procedure 接管。
 *
 * @param input - Banner 表单入参
 * @returns 创建后 DTO 或错误
 */
export async function adminCreateBanner(input: unknown): Promise<ActionResult> {
  try {
    const banner = await serverClient.content.banners.admin.create(
      contractInput<Parameters<typeof serverClient.content.banners.admin.create>[0]>(input),
    );
    return { ok: true, data: banner };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 管理员：更新 Banner（薄壳：serverClient.content.banners.admin.update）。
 *
 * UI 旧签名 (id, 全量表单) → 契约 PATCH { id, ...fields }；全量表单经 PATCH
 * 合并语义等价于全量更新（缺省字段保留现有值，全量表单无缺省）。
 *
 * @param id - Banner ID
 * @param input - Banner 表单入参
 * @returns 更新后 DTO 或错误
 */
export async function adminUpdateBanner(id: string, input: unknown): Promise<ActionResult> {
  try {
    const banner = await serverClient.content.banners.admin.update({
      ...contractInput<Omit<Parameters<typeof serverClient.content.banners.admin.update>[0], "id">>(
        input,
      ),
      id,
    });
    return { ok: true, data: banner };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/**
 * 管理员：删除 Banner（薄壳：serverClient.content.banners.admin.delete）。
 *
 * 物理删除、不存在 → 404 与审计均由 procedure 接管。
 *
 * @param id - Banner ID
 * @returns 删除结果或错误
 */
export async function adminDeleteBanner(id: string): Promise<ActionResult> {
  try {
    await serverClient.content.banners.admin.delete({ id });
    return { ok: true, data: { deleted: true as const } };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}

/**
 * 管理员：启停 Banner（薄壳：serverClient.content.banners.admin.update PATCH）。
 *
 * 契约无独立 toggle 端点：以 PATCH { isActive } 单字段部分更新承载启停
 * （审计 operationType 由中间件 deriveOperationType PATCH→UPDATE）。
 *
 * @param id - Banner ID
 * @param isActive - 目标状态
 * @returns 更新后 DTO 或错误
 */
export async function adminToggleBannerActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult> {
  try {
    const banner = await serverClient.content.banners.admin.update({
      id,
      isActive,
    });
    return { ok: true, data: banner };
  } catch (e) {
    return toActionResult(e, "操作失败");
  }
}

/**
 * 管理员：公告分页列表（薄壳：serverClient.content.announcements.admin.list）。
 *
 * @param input - 分页/筛选入参
 * @returns 分页结果或错误
 */
export async function adminListAnnouncements(input: unknown): Promise<ActionResult> {
  try {
    const data = await serverClient.content.announcements.admin.list(
      contractInput<Parameters<typeof serverClient.content.announcements.admin.list>[0]>(input),
    );
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员：公告详情（#122 编辑回填数据源——列表项不含正文，薄壳：
 * serverClient.content.announcements.admin.get）。
 *
 * @param id - 公告 ID
 * @returns 公告完整详情（含正文）
 */
export async function adminGetAnnouncement(id: string): Promise<ActionResult> {
  try {
    const announcement = await serverClient.content.announcements.admin.get({
      id: id,
    });
    return { ok: true, data: announcement };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员：创建公告（薄壳：serverClient.content.announcements.admin.create）。
 *
 * rich 正文 sanitize 后入库由 procedure 接管。
 *
 * @param input - 公告表单入参
 * @returns 创建后 DTO 或错误
 */
export async function adminCreateAnnouncement(input: unknown): Promise<ActionResult> {
  try {
    const announcement = await serverClient.content.announcements.admin.create(
      contractInput<Parameters<typeof serverClient.content.announcements.admin.create>[0]>(input),
    );
    return { ok: true, data: announcement };
  } catch (e) {
    return toActionResult(e, "创建失败");
  }
}

/**
 * 管理员：更新公告（薄壳：serverClient.content.announcements.admin.update）。
 *
 * UI 旧签名 (id, 全量表单) → 契约 PATCH { id, ...fields }（语义同 adminUpdateBanner）。
 *
 * @param id - 公告 ID
 * @param input - 公告表单入参
 * @returns 更新后 DTO 或错误
 */
export async function adminUpdateAnnouncement(id: string, input: unknown): Promise<ActionResult> {
  try {
    const announcement = await serverClient.content.announcements.admin.update({
      ...contractInput<
        Omit<Parameters<typeof serverClient.content.announcements.admin.update>[0], "id">
      >(input),
      id,
    });
    return { ok: true, data: announcement };
  } catch (e) {
    return toActionResult(e, "更新失败");
  }
}

/**
 * 管理员：启停公告（薄壳：serverClient.content.announcements.admin.update PATCH）。
 *
 * 契约无独立 toggle 端点：以 PATCH { isActive } 单字段部分更新承载启停。
 *
 * @param id - 公告 ID
 * @param isActive - 目标状态
 * @returns 更新后 DTO 或错误
 */
export async function adminToggleAnnouncementActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult> {
  try {
    const announcement = await serverClient.content.announcements.admin.update({
      id,
      isActive,
    });
    return { ok: true, data: announcement };
  } catch (e) {
    return toActionResult(e, "操作失败");
  }
}

/**
 * 管理员：删除公告（薄壳：serverClient.content.announcements.admin.delete）。
 *
 * 被 Banner 引用时拦截 409、不存在 → 404 与审计均由 procedure 接管。
 *
 * @param id - 公告 ID
 * @returns 删除结果或错误
 */
export async function adminDeleteAnnouncement(id: string): Promise<ActionResult> {
  try {
    await serverClient.content.announcements.admin.delete({ id });
    return { ok: true, data: { deleted: true as const } };
  } catch (e) {
    return toActionResult(e, "删除失败");
  }
}

/**
 * 管理员：运营位列表（薄壳：serverClient.content.placements.list）。
 *
 * 预置 seed 只读，Banner 表单下拉数据源。
 *
 * @returns 运营位列表或错误
 */
export async function adminListPlacements(): Promise<ActionResult> {
  try {
    const data = await serverClient.content.placements.list();
    return { ok: true, data };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 管理员：公告下拉选项（Banner 公告跳转选择器；仅启用中记录）。
 *
 * keep-internal：无 REST 面，无对应 procedure，保留 DAL 直调 +
 * requireAdmin 现状（W13-c 不迁移）。
 *
 * @returns { id, title } 列表或错误
 */
export async function adminListAnnouncementOptions(): Promise<ActionResult> {
  const authError = await requireAdmin();
  if (authError) return authError;
  try {
    const data = await listAnnouncementOptions(new Date());
    return { ok: true, data };
  } catch {
    return { ok: false, error: { code: "INTERNAL_ERROR", message: "查询失败" } };
  }
}
