"use client";

/**
 * Banner 管理页取数模型：列表状态（分页 + 四类筛选）与下拉数据源。
 *
 * 从 `page.tsx` 拆出以控制单文件体积；页面只保留布局与列定义。
 */
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { useIntlayer } from "next-intlayer";

import {
  adminListAnnouncementOptions,
  adminListBanners,
  adminListPlacements,
} from "@/actions/content";
import { adminListRoleOptions } from "@/actions/roles";
import type {
  AnnouncementOption,
  BannerItem,
  PlacementOption,
} from "@/app/[locale]/admin/content/banners/banner-form-sheet";
import {
  CONTENT_PAGE_SIZE,
  readOptions,
  runContentQuery,
  toRoleOptions,
  useQueryFailedText,
  type RoleOption,
  type StatusFilter,
} from "@/components/content/admin-content-atoms";
import { asEnum } from "@/db/rows";
import { jsonObject } from "@/lib/json";
import { displayText, nonEmpty } from "@/lib/text";
import { useUrlFilters } from "@/lib/ui/use-url-filters";

/** 列表 URL 参数缺省值（键集合即白名单） */
const BANNER_LIST_DEFAULTS = {
  page: "1",
  search: "",
  status: "all",
  channel: "all",
  placement: "all",
} as const;

/** URL 页码 → 正整数（非法值回落第 1 页） */
function toBannerPage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** URL status → 状态筛选（非法值回落 all） */
const BANNER_STATUSES = ["inactive", "upcoming", "active", "expired"] as const;
function toBannerStatus(raw: string | undefined): StatusFilter {
  return asEnum(raw ?? "", BANNER_STATUSES, "all");
}

/** URL channel → 渠道筛选（非法值回落 all） */
function toBannerChannel(raw: string | undefined): ChannelFilter {
  return raw === "web" || raw === "api" ? raw : "all";
}

/** 消费渠道筛选值（全部 / 网页端 / 外部 API） */
export type ChannelFilter = "all" | "web" | "api";

/** 跳转展示 */
export function linkLabel(item: BannerItem): string {
  if (item.linkType === "announcement") return `公告:${item.linkValue ?? "-"}`;
  return item.linkValue ?? "-";
}

/** 运营位展示（名称 + 尺寸；字典缺失回落 code，运营位已下线回落 id） */
export function placementLabel(
  placements: PlacementOption[],
  placementsContent: unknown,
  id: string,
): string {
  const placement = placements.find((p) => p.id === id);
  if (!placement) return id;
  const rawName = jsonObject(jsonObject(placementsContent)?.[placement.code])?.value;
  const name = typeof rawName === "string" ? rawName : placement.code;
  return `${name} (${placement.width}×${placement.height})`;
}

/** Banner 列表状态与操作 */
export interface BannersListState {
  /** 当前页 Banner */
  items: BannerItem[];
  /** 当前页 */
  page: number;
  /** 总页数（至少 1） */
  totalPages: number;
  /** 是否加载中 */
  loading: boolean;
  /** 错误文案（null 表示无错误） */
  error: string | null;
  /** 错误码（`FORBIDDEN` 时页面渲染禁止访问空态） */
  errorCode: string | null;
  /** 搜索草稿（回车才提交） */
  searchDraft: string;
  /** 搜索草稿变更 */
  onSearchDraftChange: (next: string) => void;
  /** 提交搜索（回到第 1 页） */
  onSubmitSearch: (value: string) => void;
  /** 当前状态筛选 */
  status: StatusFilter;
  /** 状态筛选变更（回到第 1 页） */
  onStatusChange: (next: string) => void;
  /** 当前渠道筛选 */
  channel: ChannelFilter;
  /** 渠道筛选变更（回到第 1 页） */
  onChannelChange: (next: string) => void;
  /** 当前运营位筛选（"all" 表示全部） */
  placementFilter: string;
  /** 运营位筛选变更（回到第 1 页） */
  onPlacementChange: (next: string) => void;
  /** 重置全部筛选 */
  onReset: () => void;
  /** 翻页（夹取到有效范围） */
  onPageChange: (next: number) => void;
  /** 重新加载当前页 */
  reload: () => void;
}

/** 当前筛选与分页状态 */
interface BannerListFilters {
  page: number;
  search: string;
  status: StatusFilter;
  channel: ChannelFilter;
  placementFilter: string;
}

/** 单页取数：把筛选状态映射为服务端查询（异常文案由 runContentQuery 归一） */
function queryBannerPage(filters: BannerListFilters, queryFailed: string) {
  return runContentQuery<BannerItem>(
    () =>
      adminListBanners({
        page: filters.page,
        pageSize: CONTENT_PAGE_SIZE,
        search: filters.search,
        status: filters.status,
        channel: filters.channel === "all" ? undefined : filters.channel,
        placementId: filters.placementFilter === "all" ? undefined : filters.placementFilter,
      }),
    queryFailed,
  );
}

/**
 * Banner 列表取数状态：分页 + 关键词 / 状态 / 渠道 / 运营位筛选。
 *
 * @returns 列表状态与筛选 / 分页回调
 */
export function useBannersList(): BannersListState {
  const queryFailed = useQueryFailedText();
  const { filters, apply } = useUrlFilters("/admin/content/banners", BANNER_LIST_DEFAULTS);
  const page = toBannerPage(filters.page);
  const search = filters.search ?? "";
  const status = toBannerStatus(filters.status);
  const channel = toBannerChannel(filters.channel);
  const placementFilter = nonEmpty(filters.placement, "all");
  const [searchDraft, setSearchDraft] = useState(search);
  const [items, setItems] = useState<BannerItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const setPage = (next: number) => apply({ page: displayText(next) });
  const setSearch = (next: string) => apply({ search: next });
  const setStatus = (next: StatusFilter) => apply({ status: next });
  const setChannel = (next: ChannelFilter) => apply({ channel: next });
  const setPlacementFilter = (next: string) => apply({ placement: next });

  /** 加载当前页（effect 驱动；失败取服务端 message，异常回落字典文案） */
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const query = await queryBannerPage(
        { page, search, status, channel, placementFilter },
        queryFailed,
      );
      if (query.data) {
        setItems(query.data.items);
        setTotal(query.data.total);
      }
      setError(query.error);
      setErrorCode(query.errorCode);
    } finally {
      setLoading(false);
    }
  }, [page, search, status, channel, placementFilter, queryFailed]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / CONTENT_PAGE_SIZE));

  const handlers = createBannerListHandlers(
    { setPage, setSearch, setSearchDraft, setStatus, setChannel, setPlacementFilter },
    totalPages,
  );
  return {
    items,
    page,
    totalPages,
    loading,
    error,
    errorCode,
    searchDraft,
    status,
    channel,
    placementFilter,
    ...handlers,
    reload: () => void load(),
  };
}

/** 列表回调依赖的状态写入器 */
interface BannerListSetters {
  setPage: (next: number) => void;
  setSearch: (next: string) => void;
  setSearchDraft: Dispatch<SetStateAction<string>>;
  setStatus: (next: StatusFilter) => void;
  setChannel: (next: ChannelFilter) => void;
  setPlacementFilter: (next: string) => void;
}

/**
 * 列表筛选 / 分页回调：任一筛选变更回到第 1 页，重置清空全部条件。
 *
 * @param setters - 列表状态写入器
 * @param totalPages - 总页数（翻页夹取上界）
 * @returns 回调集合
 */
function createBannerListHandlers(setters: BannerListSetters, totalPages: number) {
  return {
    onSearchDraftChange: setters.setSearchDraft,
    onSubmitSearch: (value: string) => {
      setters.setSearch(value);
      setters.setPage(1);
    },
    onStatusChange: (next: string) => {
      setters.setStatus(toBannerStatus(next));
      setters.setPage(1);
    },
    onChannelChange: (next: string) => {
      setters.setChannel(toBannerChannel(next));
      setters.setPage(1);
    },
    onPlacementChange: (next: string) => {
      setters.setPlacementFilter(next);
      setters.setPage(1);
    },
    onReset: () => {
      setters.setSearchDraft("");
      setters.setSearch("");
      setters.setStatus("all");
      setters.setChannel("all");
      setters.setPlacementFilter("all");
      setters.setPage(1);
    },
    onPageChange: (next: number) => setters.setPage(Math.min(Math.max(1, next), totalPages)),
  };
}

/** Banner 下拉数据源 */
export interface BannerOptionsState {
  /** 运营位选项 */
  placements: PlacementOption[];
  /** 公告选项（跳转类型 = 关联公告） */
  announcementOptions: AnnouncementOption[];
  /** 可消费角色选项 */
  roleOptions: RoleOption[];
}

/**
 * Banner 下拉数据源：运营位 + 公告选项 + 系统角色并行拉取（#2/#5 体验审查）；
 * 任一查询失败仅令对应下拉为空，不影响列表展示。
 *
 * @returns 三组下拉选项
 */
export function useBannerOptions(): BannerOptionsState {
  const content = useIntlayer("admin-banners") as { formRoleDisabled?: unknown };
  const disabledSuffix = displayText(content.formRoleDisabled ?? "（已禁用）");

  const [placements, setPlacements] = useState<PlacementOption[]>([]);
  const [announcementOptions, setAnnouncementOptions] = useState<AnnouncementOption[]>([]);
  const [roleOptions, setRoleOptions] = useState<RoleOption[]>([]);

  const loadOptions = useCallback(async () => {
    const [placementsResult, announcementsResult, rolesResult] = await Promise.all([
      adminListPlacements(),
      adminListAnnouncementOptions(),
      adminListRoleOptions(),
    ]);
    setPlacements(readOptions<PlacementOption>(placementsResult));
    setAnnouncementOptions(readOptions<AnnouncementOption>(announcementsResult));
    // #2 体验审查：读取全部角色（含已禁用——禁用角色带后缀标识，不再过滤）
    setRoleOptions(toRoleOptions(rolesResult, disabledSuffix));
  }, [disabledSuffix]);

  useEffect(() => {
    // 数据获取：setLoading(true) 同步前缀属标准 UI 状态——effect 合法用途
    // oxlint-disable-next-line
    void loadOptions();
  }, [loadOptions]);

  return { placements, announcementOptions, roleOptions };
}
