"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { getLocalizedUrl } from "intlayer";
import { useLocale } from "next-intlayer";

/** 统一的筛选键值（全部为字符串，空串表示未设置） */
export type UrlFilters = Record<string, string>;

/**
 * 从 URL 查询串读取筛选值（缺省回落 defaults；非白名单键丢弃）。
 *
 * @param params - 当前 URL 查询参数
 * @param defaults - 各筛选键的缺省值（键集合即白名单）
 * @returns 规范化后的筛选状态
 */
export function filtersFromSearchParams(
  params: { get(key: string): string | null },
  defaults: UrlFilters,
): UrlFilters {
  const next: UrlFilters = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const value = params.get(key);
    if (value !== null && value !== "") next[key] = value;
  }
  return next;
}

/**
 * 把筛选状态序列化为查询串（等于缺省值的键省略，避免 URL 噪声）。
 *
 * @param filters - 当前筛选状态
 * @param defaults - 各筛选键的缺省值
 * @returns 形如 `page=2&search=abc` 的查询串（可能为空串）
 */
export function filtersToSearchParams(filters: UrlFilters, defaults: UrlFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === "" || value === defaults[key]) continue;
    params.set(key, value);
  }
  return params.toString();
}

/**
 * 列表筛选状态 ⇄ URL 双向同步（可刷新保持、可深链分享）。
 *
 * 与 `use-users-list` 的既有实现同构：初值从 URL 读取，变更时先更新状态再
 * `router.replace`，因此刷新页面或复制链接都能复现同一筛选视图。
 *
 * @param pathname - 目标页面路径（不含 locale 前缀，如 `/admin/roles`）
 * @param defaults - 各筛选键的缺省值（键集合即白名单）
 * @returns 当前筛选状态与打补丁函数
 *
 * @example
 * ```ts
 * const { filters, apply } = useUrlFilters("/admin/roles", { page: "1" });
 * apply({ page: "2" });
 * ```
 */
export function useUrlFilters(
  pathname: string,
  defaults: UrlFilters,
): { filters: UrlFilters; apply: (patch: Partial<UrlFilters>) => void } {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale } = useLocale();
  const [filters, setFilters] = useState<UrlFilters>(() =>
    filtersFromSearchParams(searchParams, defaults),
  );
  // 同步镜像最新筛选：连续 apply（如「改搜索 + 回第 1 页」）必须基于上一次的写入值合并
  const latest = useRef<UrlFilters>(filters);
  // router 实例在测试/热重载下可能每次渲染换新：写进 ref（仅在 effect 中写，避免渲染期副作用）
  // 以免 apply 回调依赖抖动 → 取数 effect 循环
  const routerRef = useRef(router);

  useEffect(() => {
    latest.current = filters;
  }, [filters]);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const apply = useCallback(
    (patch: Partial<UrlFilters>) => {
      const next: UrlFilters = { ...latest.current };
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) next[key] = value;
      }
      latest.current = next;
      setFilters(next);
      const query = filtersToSearchParams(next, defaults);
      routerRef.current.replace(getLocalizedUrl(`${pathname}${query ? `?${query}` : ""}`, locale), {
        scroll: false,
      });
    },
    // defaults 为调用方模块级常量；纳入依赖会因对象重建导致回调抖动
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- defaults 是模块级常量
    [locale, pathname],
  );

  return { filters, apply };
}
