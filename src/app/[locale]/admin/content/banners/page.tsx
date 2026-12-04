"use client";

/**
 * Admin Banner 管理页（admin/content/banners）。
 *
 * 用户故事：US-01~05/14/18（列表、筛选、启停、删除、跳转展示）。
 * 列表壳 / 列定义 / 工具栏 / 分页 / 删除确认与表单字段组复用内容公共层
 * `@/components/content/admin-content-atoms`；本文件只保留 Banner 专属差异：
 * 缩略图 / 运营位 / 跳转 / 排序列、渠道与运营位筛选、下拉数据源与跳转展示。
 */

import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import { adminDeleteBanner, adminToggleBannerActive } from "@/actions/content";
import {
  BannerFormSheet,
  type BannerItem,
  type PlacementOption,
} from "@/app/[locale]/admin/content/banners/banner-form-sheet";
import {
  linkLabel,
  placementLabel,
  useBannerOptions,
  useBannersList,
} from "@/app/[locale]/admin/content/banners/banners-page-model";
import { type ListColumn, type RowAction } from "@/components/admin/list-layout";
import {
  ContentFilterBar,
  type ContentCommonLabels,
  ContentDeleteConfirmDialog,
  contentActionsColumn,
  ContentAdminListPage,
  contentRowActionItems,
  contentStatusColumn,
  contentWindowColumn,
  useContentFormState,
  useContentRowActions,
  type ContentRowActions,
} from "@/components/content/admin-content-atoms";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAppFormatter, type UseAppFormatter } from "@/lib/i18n/use-app-formatter";

/**
 * Banner 页字典字段（结构显式声明：字典键改名时此处编译期即报错）。
 */
interface BannerContent extends ContentCommonLabels {
  title: ReactNode;
  description: ReactNode;
  add: ReactNode;
  columnsThumbnail: ReactNode;
  columnsPlacement: ReactNode;
  columnsLink: ReactNode;
  columnsSort: ReactNode;
}

/** Banner 列定义参数 */
interface BannerColumnsOptions {
  /** admin-banners 字典 */
  content: BannerContent;
  /** placements 字典（运营位展示名） */
  placementsContent: unknown;
  /** 应用时区日期格式化器 */
  formatDate: UseAppFormatter["formatDate"];
  /** 运营位选项（名称 + 尺寸） */
  placements: PlacementOption[];
  /** 打开编辑抽屉 */
  onEdit: (item: BannerItem) => void;
  /** 行操作（启停 / 删除） */
  rowActions: ContentRowActions<BannerItem>;
}

/**
 * Banner 行内操作（编辑 / 启停 / 删除）。
 *
 * @param item - Banner 行
 * @param options - 列定义参数（字典 / 编辑回调 / 行操作）
 * @returns 操作项数组
 */
function bannerRowActions(item: BannerItem, options: BannerColumnsOptions): RowAction[] {
  return contentRowActionItems(item, options.content, options.onEdit, options.rowActions);
}

/**
 * Banner 列定义（8 列：缩略图 / 标题 / 运营位 / 跳转 / 排序 / 状态 / 展示窗口 / 操作）。
 *
 * 状态列与展示窗口列复用内容公共层，操作列按行派生「启用 / 停用」文案。
 *
 * @param options - 列定义参数
 * @returns 列定义数组
 */
function buildBannerColumns(options: BannerColumnsOptions): Array<ListColumn<BannerItem>> {
  const { content, placements, placementsContent, formatDate } = options;
  return [
    {
      key: "thumbnail",
      header: content.columnsThumbnail,
      render: (item) => (
        // eslint-disable-next-line @next/next/no-img-element -- 缩略图 URL 为 CMS 配置的任意外部 https 主机，next/image 需静态 remotePatterns 白名单，无法覆盖任意域名（CSP img-src https: 已放行）
        <img
          src={item.imageUrl}
          alt={item.title}
          className="h-10 w-24 rounded object-cover"
          loading="lazy"
        />
      ),
    },
    {
      key: "title",
      header: content.columnsTitle,
      cellClassName: "max-w-[180px] truncate font-medium",
      render: (item) => item.title,
    },
    {
      key: "placement",
      header: content.columnsPlacement,
      cellClassName: "max-w-[200px] truncate text-xs text-muted-foreground",
      render: (item) => placementLabel(placements, placementsContent, item.placementId),
    },
    {
      key: "link",
      header: content.columnsLink,
      cellClassName: "max-w-[160px] truncate text-xs",
      render: (item) => linkLabel(item),
    },
    {
      key: "sort",
      header: content.columnsSort,
      render: (item) => item.sortOrder,
    },
    contentStatusColumn<BannerItem>({ header: content.columnsStatus, content }),
    contentWindowColumn<BannerItem>(content.columnsWindow, formatDate),
    contentActionsColumn<BannerItem>(content.columnsActions, (item) =>
      bannerRowActions(item, options),
    ),
  ];
}

/**
 * Admin Banner 管理页（admin/content/banners）。
 *
 * 用户故事：US-01~05/14/18（列表、筛选、启停、删除、跳转展示）。
 *
 * @returns Banner 管理页 JSX
 */
export default function BannersPage() {
  const content = useIntlayer("admin-banners") as BannerContent;
  const shared = useIntlayer("admin-pages");
  const placementsContent = useIntlayer("placements");
  const allLabel = shared["admin-pages.all"] ?? "全部";
  const { formatDate } = useAppFormatter();
  const list = useBannersList();
  const { placements, announcementOptions, roleOptions } = useBannerOptions();
  const { formOpen, setFormOpen, editing, openCreate, openEdit } =
    useContentFormState<BannerItem>();

  const rowActions = useContentRowActions<BannerItem>({
    reload: list.reload,
    toggle: (item) => adminToggleBannerActive(item.id, !item.isActive),
    remove: (item) => adminDeleteBanner(item.id),
    labels: content,
  });
  const columns = buildBannerColumns({
    content,
    placementsContent,
    formatDate,
    placements,
    onEdit: openEdit,
    rowActions,
  });

  return (
    <ContentAdminListPage
      content={content}
      list={{ ...list, errorType: list.errorCode === "FORBIDDEN" ? "forbidden" : "error" }}
      filters={
        <ContentFilterBar
          searchDraft={list.searchDraft}
          onSearchDraftChange={list.onSearchDraftChange}
          onSubmitSearch={list.onSubmitSearch}
          status={list.status}
          onStatusChange={list.onStatusChange}
          statusLabels={content}
          statusTriggerClassName="w-36"
          onReset={list.onReset}
        >
          <Select value={list.channel} onValueChange={list.onChannelChange}>
            <SelectTrigger className="w-36">
              <SelectValue placeholder={allLabel} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{allLabel}</SelectItem>
              <SelectItem value="web">web</SelectItem>
              <SelectItem value="api">api</SelectItem>
            </SelectContent>
          </Select>
          <Select value={list.placementFilter} onValueChange={list.onPlacementChange}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder={content.columnsPlacement} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{allLabel}</SelectItem>
              {placements.map((placement) => (
                <SelectItem key={placement.id} value={placement.id}>
                  {placement.code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ContentFilterBar>
      }
      columns={columns}
      rowKey={(row) => row.id}
      onAction={openCreate}
    >
      <BannerFormSheet
        key={formOpen ? (editing?.id ?? "new") : "closed"}
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        placements={placements}
        announcementOptions={announcementOptions}
        roleOptions={roleOptions}
        onSaved={list.reload}
      />
      <ContentDeleteConfirmDialog content={content} rowActions={rowActions} />
    </ContentAdminListPage>
  );
}
