/**
 * A14 条目服务端筛选行（关键词 / 匹配方式 / 来源 / 启停）。
 *
 * 纯受控组件：关键词只在回车或「搜索」按钮提交后生效，避免逐字触发请求；
 * 下拉变化立即上抛，由容器重置游标并重拉第一页。
 */
"use client";

import { useState } from "react";
import type React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { asEnum } from "@/db/rows";

/** 文案节点形态 */
type Copy = { value: string };

/** 筛选行所需字典键（`PolicyDetailContent` 的结构子集） */
interface FilterContent {
  filterQ: Copy;
  filterQPlaceholder: Copy;
  filterQAction: Copy;
  filterAll: Copy;
  filterEntryType: Copy;
  filterOrigin: Copy;
  filterEnabled: Copy;
  entryTypeDomain: Copy;
  entryTypeWildcard: Copy;
  entryTypeRegex: Copy;
  entryTypeAdblock: Copy;
  originUser: Copy;
  originSource: Copy;
  enabled: Copy;
  disabled: Copy;
}

/** 匹配方式筛选项（`all` 不传服务端）。 */
export const ENTRY_TYPE_FILTERS = ["all", "domain", "wildcard", "regex", "adblock"] as const;
export type EntryTypeFilter = (typeof ENTRY_TYPE_FILTERS)[number];

/** 来源筛选项（`all` 不传服务端）。 */
export const ORIGIN_FILTERS = ["all", "user", "source"] as const;
export type OriginFilter = (typeof ORIGIN_FILTERS)[number];

/** 启停三态筛选项。 */
export const ENABLED_FILTERS = ["all", "enabled", "disabled"] as const;
export type EnabledFilter = (typeof ENABLED_FILTERS)[number];

/** 条目服务端筛选状态（`q` 为空串表示不筛）。 */
export interface EntriesFilters {
  /** 关键词（已提交的生效值，非输入框草稿） */
  q: string;
  /** 匹配方式 */
  entryType: EntryTypeFilter;
  /** 来源 */
  origin: OriginFilter;
  /** 启停 */
  enabled: EnabledFilter;
}

/** 默认筛选（空关键词 + 三个「全部」）。 */
export const EMPTY_ENTRY_FILTERS: EntriesFilters = {
  q: "",
  entryType: "all",
  origin: "all",
  enabled: "all",
};

/** 原生下拉通用样式（与 shadcn Input 高度对齐） */
const SELECT_CLASS =
  "h-9 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** 匹配方式标签（未知值原样回显，便于发现契约漂移） */
export function entryTypeLabel(entryType: string, content: FilterContent): string {
  const labels: Record<string, string> = {
    domain: content.entryTypeDomain.value,
    wildcard: content.entryTypeWildcard.value,
    regex: content.entryTypeRegex.value,
    adblock: content.entryTypeAdblock.value,
  };
  return labels[entryType] ?? entryType;
}

/** 带 aria-label 的原生下拉（选项由调用方给） */
function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <select
      className={SELECT_CLASS}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </select>
  );
}

/**
 * 三个服务端筛选下拉：匹配方式 / 来源 / 启停。
 *
 * @param filters - 当前生效的筛选
 * @param content - 三语字典
 * @param onChange - 筛选变化回调
 * @returns 筛选下拉组
 */
function FilterSelects({
  filters,
  content,
  onChange,
}: {
  filters: EntriesFilters;
  content: FilterContent;
  onChange: (next: EntriesFilters) => void;
}): React.ReactNode {
  return (
    <>
      <FilterSelect
        label={content.filterEntryType.value}
        value={filters.entryType}
        onChange={(value) =>
          onChange({ ...filters, entryType: asEnum(value, ENTRY_TYPE_FILTERS, "all") })
        }
      >
        <option value="all">{content.filterAll.value}</option>
        <option value="domain">{content.entryTypeDomain.value}</option>
        <option value="wildcard">{content.entryTypeWildcard.value}</option>
        <option value="regex">{content.entryTypeRegex.value}</option>
        <option value="adblock">{content.entryTypeAdblock.value}</option>
      </FilterSelect>

      <FilterSelect
        label={content.filterOrigin.value}
        value={filters.origin}
        onChange={(value) => onChange({ ...filters, origin: asEnum(value, ORIGIN_FILTERS, "all") })}
      >
        <option value="all">{content.filterAll.value}</option>
        <option value="user">{content.originUser.value}</option>
        <option value="source">{content.originSource.value}</option>
      </FilterSelect>

      <FilterSelect
        label={content.filterEnabled.value}
        value={filters.enabled}
        onChange={(value) =>
          onChange({ ...filters, enabled: asEnum(value, ENABLED_FILTERS, "all") })
        }
      >
        <option value="all">{content.filterAll.value}</option>
        <option value="enabled">{content.enabled.value}</option>
        <option value="disabled">{content.disabled.value}</option>
      </FilterSelect>
    </>
  );
}

/**
 * 条目筛选行：关键词（回车/按钮提交）+ 匹配方式 + 来源 + 启停。
 *
 * @param filters - 当前生效的筛选
 * @param busy - 条目请求进行中（提交按钮禁用）
 * @param content - 三语字典
 * @param onChange - 筛选变化回调（由容器重置游标并重拉第一页）
 */
export function EntriesFilterBar({
  filters,
  busy,
  content,
  onChange,
}: {
  filters: EntriesFilters;
  busy: boolean;
  content: FilterContent;
  onChange: (next: EntriesFilters) => void;
}): React.ReactNode {
  // 输入框草稿：只有回车/按钮才写入 filters.q，避免逐字触发请求
  const [draft, setDraft] = useState(filters.q);

  const submit = (event: React.SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const next = draft.trim();
    setDraft(next);
    onChange({ ...filters, q: next });
  };

  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={submit}>
      <Input
        id="policy-entries-q"
        className="w-56"
        value={draft}
        maxLength={64}
        autoComplete="off"
        aria-label={content.filterQ.value}
        placeholder={content.filterQPlaceholder.value}
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button type="submit" size="sm" variant="secondary" disabled={busy}>
        {content.filterQAction.value}
      </Button>
      <FilterSelects filters={filters} content={content} onChange={onChange} />
    </form>
  );
}
