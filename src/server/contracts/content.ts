/**
 * Content oRPC Contract（需求文档 §4.3）。
 *
 * contract-first：先定义类型契约，procedure 实现后置（src/server/procedures/content.ts）。
 *
 * - 公开端点（无认证 + authMiddleware 匿名 IP 限流）：仅输出 channel=api 且
 *   全部角色可见的展示中数据，DTO 不含内部字段
 * - Admin 端点（requirePermission("content.manage")）：更新统一 PATCH
 *   （审计 deriveOperationType PATCH→UPDATE）
 * - 输入 Schema 复用 src/schemas/content.ts（与 Server Actions 同源，防漂移）
 */
import { oc } from "@orpc/contract";

import { z } from "zod";

import { PaginatedResponseSchema } from "@/schemas/common";
import {
  AnnouncementInputSchema,
  AnnouncementUpdateInputSchema,
  BannerInputSchema,
  BannerUpdateInputSchema,
  ContentQuerySchema,
} from "@/schemas/content";
import { commonErrors, paginationInputSchema } from "@/server/schemas/common";

// W13-c 拆分（lint max-lines）：schema 定义迁至 ./content-schemas（Barrel 再导出保持既有引用面）
import {
  announcementAdminListItemSchema,
  announcementAdminOutputSchema,
  announcementPublicDetailSchema,
  announcementPublicListItemSchema,
  bannerAdminOutputSchema,
  bannerPublicOutputSchema,
  placementOutputSchema,
} from "./content-schemas";
import { publicSpec, protectedSpec } from "./security";
export * from "./content-schemas";

/**
 * Banner PATCH 入参（扁平结构：id 为路径参数，其余字段即请求体）。
 *
 * 与 organizations/roles 的 update 契约同风格，避免 OpenAPI 生成
 * `{ id, body }` 双层请求体。
 */
export const bannerUpdateContractInputSchema = BannerUpdateInputSchema.extend({
  id: z.string().describe("主键 ID（Banner ID）"),
});

/**
 * 公告 PATCH 入参（扁平结构：id 为路径参数，其余字段即请求体）。
 */
export const announcementUpdateContractInputSchema = AnnouncementUpdateInputSchema.extend({
  id: z.string().describe("公告 ID"),
});

/**
 * Content 契约集合。
 *
 * RPC 树键：banners / announcements / placements（顶层），
 * 公开端点键 list/detail，Admin 端点键 admin.{list,create,update,delete}。
 */
export const contentContract = {
  banners: {
    /** 公开：按运营位 code 取 Banner 列表（仅 api 渠道位） */
    list: oc
      .route({
        method: "GET",
        path: "/banners",
        summary: "按运营位获取 Banner 列表（APP 端消费）",
        description:
          "按运营位编码返回当前展示中的 Banner 公开列表，供 APP 端布局消费。权限：无需认证，游客可访问；匿名请求按 IP 限流。副作用：无（只读）。约束：仅 api 渠道运营位（web 位返回 404）；仅返回 channel=api 且 visibleToRoles=null 的展示中数据；响应统一 no-store（不启用共享缓存）。",
        successDescription: "展示中 Banner 公开列表（含运营位尺寸规格）",
        tags: ["content"],
        spec: publicSpec,
      })
      .input(
        z.object({
          placement: z.string().min(1).describe("运营位编码（仅 api 渠道位，web 位返回 404）"),
        }),
      )
      .output(z.array(bannerPublicOutputSchema))
      .errors(commonErrors),

    admin: {
      list: oc
        .route({
          method: "GET",
          path: "/admin/banners",
          summary: "管理端 Banner 分页列表",
          description:
            "管理端分页查询全部 Banner（含未展示/已下线）。权限：content.manage。副作用：无（只读）。约束：返回消费范围与派生状态字段供管理台展示。",
          successDescription: "管理端 Banner 分页列表",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(ContentQuerySchema)
        .output(PaginatedResponseSchema(bannerAdminOutputSchema))
        .errors(commonErrors),

      create: oc
        .route({
          method: "POST",
          path: "/admin/banners",
          successStatus: 201,
          summary: "创建 Banner",
          description:
            "创建运营位 Banner。权限：content.manage。副作用：写操作，审计中间件落库（CREATE）。约束：入参经 validateBannerWrite 同源校验（运营位/时间窗/linkType 组合等业务规则）。",
          successDescription: "新建 Banner 详情",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(BannerInputSchema)
        .output(bannerAdminOutputSchema)
        .errors(commonErrors),

      update: oc
        .route({
          method: "PATCH",
          path: "/admin/banners/{id}",
          summary: "更新 Banner（PATCH 部分更新：缺省字段保留现有值）",
          description:
            "部分更新 Banner：缺省字段保留现有值、显式 null 清空 nullable 字段，合并后全量校验。权限：content.manage。副作用：写操作，审计中间件落库（UPDATE）。约束：合并结果校验失败 400；Banner 不存在 404。",
          successDescription: "更新后的 Banner 详情",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(bannerUpdateContractInputSchema)
        .output(bannerAdminOutputSchema)
        .errors(commonErrors),

      delete: oc
        .route({
          method: "DELETE",
          successStatus: 204,
          path: "/admin/banners/{id}",
          summary: "删除 Banner",
          description:
            "删除指定 Banner。权限：content.manage。副作用：写操作，审计中间件落库（DELETE）。约束：Banner 不存在 404。",
          successDescription: "无响应体（204）",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(z.object({ id: z.string().describe("主键 ID（Banner ID）") }))
        .errors(commonErrors),
    },
  },

  announcements: {
    /** 公开：公告分页列表（不含正文） */
    list: oc
      .route({
        method: "GET",
        path: "/announcements",
        summary: "公告分页列表（APP 端消费）",
        description:
          "分页返回展示中的公示公告公开列表（不含正文，正文走详情端点）。权限：无需认证，游客可访问；匿名请求按 IP 限流。副作用：无（只读）。约束：响应统一 no-store（不启用共享缓存）。",
        successDescription: "公示公告分页列表（不含正文）",
        tags: ["content"],
        spec: publicSpec,
      })
      .input(paginationInputSchema)
      .output(PaginatedResponseSchema(announcementPublicListItemSchema))
      .errors(commonErrors),

    /** 公开：公告详情（不存在或非展示中 → 404） */
    detail: oc
      .route({
        method: "GET",
        path: "/announcements/{id}",
        summary: "公告详情（APP 端消费）",
        description:
          "返回公告详情（含 rich 正文，读时净化）。权限：无需认证，游客可访问。副作用：无（只读）。约束：不存在或非展示中 404；响应统一 no-store（不启用共享缓存）。",
        successDescription: "公告详情（含净化后的 rich 正文）",
        tags: ["content"],
        spec: publicSpec,
      })
      .input(z.object({ id: z.string().describe("公告 ID") }))
      .output(announcementPublicDetailSchema)
      .errors(commonErrors),

    admin: {
      /** #122：管理端按 id 拉取公告详情（含正文，编辑回填专用；公开端点仅「展示中」可达，无法覆盖停用/过期公告） */
      get: oc
        .route({
          method: "GET",
          path: "/admin/announcements/{id}",
          summary: "管理端公告详情（含正文，编辑回填）",
          description:
            "按 id 读取公告完整详情（含 alert/rich 正文）。权限：content.manage。副作用：无（只读）。约束：rich 正文为入库后净化 HTML；不存在 404。关联 #122——编辑表单回填数据源（列表项不含正文）。",
          successDescription: "管理端公告详情（含正文）",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(z.object({ id: z.string().describe("公告 ID") }))
        .output(announcementAdminOutputSchema)
        .errors(commonErrors),

      list: oc
        .route({
          method: "GET",
          path: "/admin/announcements",
          summary: "管理端公告分页列表",
          description:
            "管理端分页查询全部公告（含未展示）。权限：content.manage。副作用：无（只读）。约束：列表项不含 rich 正文（详情走公开端点或编辑回填）。",
          successDescription: "管理端公告分页列表（不含正文）",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(ContentQuerySchema)
        .output(PaginatedResponseSchema(announcementAdminListItemSchema))
        .errors(commonErrors),

      create: oc
        .route({
          method: "POST",
          path: "/admin/announcements",
          successStatus: 201,
          summary: "创建公告",
          description:
            "创建运营公告。权限：content.manage。副作用：写操作，审计中间件落库（CREATE）。约束：rich 正文为空 400；正文经 sanitize 净化后持久化。",
          successDescription: "新建公告详情",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(AnnouncementInputSchema)
        .output(announcementAdminOutputSchema)
        .errors(commonErrors),

      update: oc
        .route({
          method: "PATCH",
          path: "/admin/announcements/{id}",
          summary: "更新公告（PATCH 部分更新：缺省字段保留现有值）",
          description:
            "部分更新公告：缺省字段保留现有值、显式 null 清空 nullable 字段。权限：content.manage。副作用：写操作，审计中间件落库（UPDATE）。约束：非法字段组合 400；公告不存在 404。",
          successDescription: "更新后的公告详情",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(announcementUpdateContractInputSchema)
        .output(announcementAdminOutputSchema)
        .errors(commonErrors),

      delete: oc
        .route({
          method: "DELETE",
          successStatus: 204,
          path: "/admin/announcements/{id}",
          summary: "删除公告（被 Banner 引用 → 409）",
          description:
            "删除指定公告。权限：content.manage。副作用：写操作，审计中间件落库（DELETE）。约束：被 Banner 引用时 409 CONFLICT（先解除引用）；不存在 404。",
          successDescription: "无响应体（204）",
          tags: ["content-admin"],
          spec: protectedSpec,
        })
        .input(z.object({ id: z.string().describe("公告 ID") }))
        .errors(commonErrors),
    },
  },

  placements: {
    /** Admin 只读：运营位列表（外部编排 + 管理端下拉） */
    list: oc
      .route({
        method: "GET",
        path: "/admin/placements",
        summary: "运营位列表（只读）",
        description:
          "读取全部运营位定义（编码/尺寸/渠道）。权限：content.manage。副作用：无（只读）。约束：供外部编排与管理端下拉使用。",
        successDescription: "运营位数组响应",
        tags: ["content-admin"],
        spec: protectedSpec,
      })
      .output(z.array(placementOutputSchema))
      .errors(commonErrors),
  },
};
