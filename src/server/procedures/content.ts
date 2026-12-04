/**
 * Content oRPC Procedure 实现（需求文档 §4.3）。
 *
 * 模式：`implement(contentContract).$context<Context>().use(authMiddleware).use(auditWriteMiddleware)`
 *
 * - 公开端点（banners.list / announcements.list / announcements.detail）：
 *   无认证 + authMiddleware 匿名分支按 IP 限流；仅输出 channel=api 且
 *   visibleToRoles=null 的展示中数据；rich 正文读时再净化（双保险）
 * - Admin 端点（banners.admin.* / announcements.admin.* / placements.list）：
 *   requirePermission()；更新统一 PATCH（审计 UPDATE）
 * - 写操作共用 validateBannerWrite（与 Server Actions 同源，防双通道口径分裂）
 */
import { implement } from "@orpc/server";

import {
  toAnnouncementWriteInput,
  toBannerValidationInput,
  toBannerWriteInput,
  validateBannerWrite,
} from "@/lib/content/validate-banner";
import { sanitizeRichHtml } from "@/lib/sanitize";
import { AnnouncementInputSchema, BannerInputSchema } from "@/schemas/content";
import type { Context } from "@/server/context";
import { contentContract } from "@/server/contracts/content";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import {
  authMiddleware,
  auditWriteMiddleware,
  optionalAuthMiddleware,
  requirePermission,
} from "@/server/middlewares";

/**
 * 部分更新合并（PATCH 语义）：
 * - 缺省（undefined）字段保留现有值
 * - 显式 null 清空 nullable 字段（null !== undefined，循环保留）
 *
 * @param existing - 现有完整值
 * @param patch - 部分更新（可选字段）
 * @returns 合并结果（形状与 existing 一致）
 */
function mergePatch<T extends Record<string, unknown>>(
  existing: T,
  patch: { [K in keyof T]?: T[K] | undefined },
): T {
  const result: T = { ...existing };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) Reflect.set(result, key, value);
  }
  return result;
}

/** BannerAdminDTO → 合并形状（ISO 字符串时间，供 schema 全量校验） */
function bannerMergeShape(dto: {
  title: string;
  placementId: string;
  imageUrl: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  linkType: "none" | "url" | "internal" | "announcement";
  linkValue: string | null;
  linkTarget: "_self" | "_blank";
  channels: ("web" | "api")[];
  visibleToRoles: string[] | null;
  sortOrder: number;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
}) {
  return {
    title: dto.title,
    placementId: dto.placementId,
    imageUrl: dto.imageUrl,
    mediaUrl: dto.mediaUrl,
    mediaType: dto.mediaType,
    linkType: dto.linkType,
    linkValue: dto.linkValue,
    linkTarget: dto.linkTarget,
    channels: dto.channels,
    visibleToRoles: dto.visibleToRoles,
    sortOrder: dto.sortOrder,
    isActive: dto.isActive,
    startsAt: dto.startsAt,
    endsAt: dto.endsAt,
  };
}

/** AnnouncementAdminDTO → 合并形状（ISO 字符串时间） */
function announcementMergeShape(dto: {
  title: string;
  contentType: "alert" | "rich";
  content: string;
  alertVariant: "info" | "warning" | "error" | "success" | null;
  isPinned: boolean;
  channels: ("web" | "api")[];
  visibleToRoles: string[] | null;
  isActive: boolean;
  startsAt: string | null;
  endsAt: string | null;
}) {
  return {
    title: dto.title,
    contentType: dto.contentType,
    content: dto.content,
    alertVariant: dto.alertVariant,
    isPinned: dto.isPinned,
    channels: dto.channels,
    visibleToRoles: dto.visibleToRoles,
    isActive: dto.isActive,
    startsAt: dto.startsAt,
    endsAt: dto.endsAt,
  };
}

/**
 * 路由构建基座（**无中间件**）。
 *
 * #128 根治：oRPC `implement(x).use(mw)` 的中间件队列会在每次 `.router()` 构建
 * 时被 augmentContractRouter 递归合并进所有叶子——路由嵌套 N 层即重复应用 N+1 次。
 * 因此 **router 一律由无中间件的 `impl` 构建**，中间件只经 `proc`（叶子基座）注入，
 * 保证每个叶子恰好携带一次 auth + 写审计队列。
 *
 * 路由构建基座：仅用于 `.router()`；叶子构建基座：`proc`。
 */
const impl = implement(attachPermissionMeta(contentContract)).$context<Context>();
/** 公开叶子基座（可选认证：有效身份可用，匿名/无效 Bearer 降级游客） */
const publicProc = impl.use(optionalAuthMiddleware);
/** 管理叶子基座（auth + 写审计中间件，每个叶子恰好注入一次） */
const proc = impl.use(authMiddleware).use(auditWriteMiddleware);

/**
 * Content 契约实现。
 *
 * RPC 树顶层键：banners / announcements / placements（auditWriteMiddleware 的
 * targetResource 取 path[0]，顶层键即资源名）。
 */
export const content = impl.router({
  banners: impl.banners.router({
    /** 公开：按运营位取 Banner（仅 api 渠道位，按运营位过滤） */
    list: publicProc.banners.list.handler(async ({ input }) => {
      const { getPlacementByCode, listVisibleBanners } = await import("@/data/content");
      const placement = await getPlacementByCode(input.placement);
      if (placement?.channel !== "api") {
        throw new errorFactories.NOT_FOUND({ message: "运营位不存在或不可用" });
      }
      return listVisibleBanners("api", null, new Date(), placement.id);
    }),

    admin: impl.banners.admin.router({
      list: proc.banners.admin.list.use(requirePermission()).handler(async ({ input }) => {
        const { listBanners } = await import("@/data/content");
        return listBanners(input, new Date());
      }),

      create: proc.banners.admin.create.use(requirePermission()).handler(async ({ input }) => {
        const error = await validateBannerWrite(toBannerValidationInput(input));
        if (error) {
          throw new errorFactories.VALIDATION_ERROR({ message: error });
        }
        const { createBanner } = await import("@/data/content");
        return createBanner(toBannerWriteInput(input), undefined, new Date());
      }),

      update: proc.banners.admin.update.use(requirePermission()).handler(async ({ input }) => {
        const { id, ...patch } = input;
        const { getBannerById, updateBanner } = await import("@/data/content");
        const existing = await getBannerById(id, new Date());
        if (!existing) {
          throw new errorFactories.NOT_FOUND({ message: "Banner 不存在" });
        }
        // PATCH 合并：缺省保留现有，显式 null 清空 nullable（OCR medium）
        const merged = mergePatch(bannerMergeShape(existing), patch);
        // 合并结果全量校验（防缺省组合产生非法状态）
        const parsed = BannerInputSchema.safeParse(merged);
        if (!parsed.success) {
          throw new errorFactories.VALIDATION_ERROR({ message: "参数无效" });
        }
        const error = await validateBannerWrite(toBannerValidationInput(parsed.data));
        if (error) {
          throw new errorFactories.VALIDATION_ERROR({ message: error });
        }
        return updateBanner(input.id, toBannerWriteInput(parsed.data), new Date());
      }),

      delete: proc.banners.admin.delete.use(requirePermission()).handler(async ({ input }) => {
        const { deleteBanner } = await import("@/data/content");
        const deleted = await deleteBanner(input.id);
        if (!deleted) {
          throw new errorFactories.NOT_FOUND({ message: "Banner 不存在" });
        }
      }),
    }),
  }),

  announcements: impl.announcements.router({
    /** 公开：公告分页列表（不含正文） */
    list: publicProc.announcements.list.handler(async ({ input }) => {
      const { listPublicAnnouncements } = await import("@/data/content");
      return listPublicAnnouncements("api", null, new Date(), input.page, input.pageSize);
    }),

    /** 公开：公告详情（rich 正文读时再净化） */
    detail: publicProc.announcements.detail.handler(async ({ input }) => {
      const { getPublicAnnouncement } = await import("@/data/content");
      const announcement = await getPublicAnnouncement(input.id, "api", null, new Date());
      if (!announcement) {
        throw new errorFactories.NOT_FOUND({ message: "公告不存在" });
      }
      return {
        ...announcement,
        content:
          announcement.contentType === "rich"
            ? sanitizeRichHtml(announcement.content)
            : announcement.content,
      };
    }),

    admin: impl.announcements.admin.router({
      /** #122：编辑回填数据源（列表项不含正文；公开详情端点仅「展示中」可达） */
      get: proc.announcements.admin.get.use(requirePermission()).handler(async ({ input }) => {
        const { getAnnouncementById } = await import("@/data/content");
        const dto = await getAnnouncementById(input.id, new Date());
        if (!dto) {
          throw new errorFactories.NOT_FOUND({ message: "公告不存在" });
        }
        return dto;
      }),

      list: proc.announcements.admin.list.use(requirePermission()).handler(async ({ input }) => {
        const { listAnnouncements } = await import("@/data/content");
        return listAnnouncements(input, new Date());
      }),

      create: proc.announcements.admin.create
        .use(requirePermission())
        .handler(async ({ input }) => {
          const write = toAnnouncementWriteInput(input);
          if (!write.content) {
            throw new errorFactories.VALIDATION_ERROR({ message: "正文内容无效" });
          }
          const { createAnnouncement } = await import("@/data/content");
          return createAnnouncement(write, undefined, new Date());
        }),

      update: proc.announcements.admin.update
        .use(requirePermission())
        .handler(async ({ input }) => {
          const { id, ...patch } = input;
          const { getAnnouncementById, updateAnnouncement } = await import("@/data/content");
          const existing = await getAnnouncementById(id, new Date());
          if (!existing) {
            throw new errorFactories.NOT_FOUND({ message: "公告不存在" });
          }
          // PATCH 合并：缺省保留现有，显式 null 清空 nullable（OCR medium）
          const merged = mergePatch(announcementMergeShape(existing), patch);
          // 合并结果全量校验（防缺省组合产生非法状态）
          const parsed = AnnouncementInputSchema.safeParse(merged);
          if (!parsed.success) {
            throw new errorFactories.VALIDATION_ERROR({ message: "参数无效" });
          }
          const write = toAnnouncementWriteInput(parsed.data);
          if (!write.content) {
            throw new errorFactories.VALIDATION_ERROR({ message: "正文内容无效" });
          }
          return updateAnnouncement(input.id, write, new Date());
        }),

      delete: proc.announcements.admin.delete
        .use(requirePermission())
        .handler(async ({ input }) => {
          const { isAnnouncementReferenced, deleteAnnouncement } = await import("@/data/content");
          const referenced = await isAnnouncementReferenced(input.id);
          if (referenced) {
            throw new errorFactories.CONFLICT({ message: "该公告被 Banner 引用，请先解除引用" });
          }
          const deleted = await deleteAnnouncement(input.id);
          if (!deleted) {
            throw new errorFactories.NOT_FOUND({ message: "公告不存在" });
          }
        }),
    }),
  }),

  placements: impl.placements.router({
    /** Admin 只读：运营位列表 */
    list: proc.placements.list.use(requirePermission()).handler(async () => {
      const { listPlacements } = await import("@/data/content");
      return listPlacements();
    }),
  }),
});
