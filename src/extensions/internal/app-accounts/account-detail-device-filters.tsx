/**
 * A13「设备成员」tab 的筛选条与 URL 映射。
 *
 * 筛选状态以 `dq/ddevice/dplatform/dstatus/drole` 落在 URL 上，刷新/分享后
 * 仍保持同一批设备，且与页面 `tab` 参数互不覆盖。
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { text, type DetailContent } from "./account-detail-primitives";

/** 设备状态筛选（`all` 表示不限） */
export type DeviceStatusFilter = "all" | "active" | "suspended" | "removed";

/** 设备角色筛选（`all` 表示不限） */
export type DeviceRoleFilter = "all" | "master" | "member";

/** 设备成员筛选条件 */
export interface DeviceFilterState {
  /** 关键词（设备名模糊匹配） */
  q: string;
  /** 设备 ID 精确匹配 */
  deviceId: string;
  /** 平台精确匹配 */
  platform: string;
  /** 状态 */
  status: DeviceStatusFilter;
  /** 角色 */
  role: DeviceRoleFilter;
}

/** 空筛选（重置用） */
export const EMPTY_DEVICE_FILTERS: DeviceFilterState = {
  q: "",
  deviceId: "",
  platform: "",
  status: "all",
  role: "all",
};

const STATUS_VALUES: readonly DeviceStatusFilter[] = ["all", "active", "suspended", "removed"];
const ROLE_VALUES: readonly DeviceRoleFilter[] = ["all", "master", "member"];

/** URL 参数名 → 筛选字段 */
const FILTER_PARAMS = {
  dq: "q",
  ddevice: "deviceId",
  dplatform: "platform",
  dstatus: "status",
  drole: "role",
} as const;

type FilterParamName = keyof typeof FILTER_PARAMS;

function readStatus(raw: string | null): DeviceStatusFilter {
  return STATUS_VALUES.find((value) => value === raw) ?? "all";
}

function readRole(raw: string | null): DeviceRoleFilter {
  return ROLE_VALUES.find((value) => value === raw) ?? "all";
}

/** URL 参数 → 设备筛选（非法枚举回落 all） */
export function deviceFiltersFromParams(params: URLSearchParams): DeviceFilterState {
  return {
    q: params.get("dq") ?? "",
    deviceId: params.get("ddevice") ?? "",
    platform: params.get("dplatform") ?? "",
    status: readStatus(params.get("dstatus")),
    role: readRole(params.get("drole")),
  };
}

/** 设备筛选 → 合并后的查询串（空值与 all 删除，其余覆盖写入） */
export function withDeviceFilters(params: URLSearchParams, filters: DeviceFilterState): string {
  const next = new URLSearchParams(params.toString());
  Object.keys(FILTER_PARAMS).forEach((param) => next.delete(param));
  const entries: Array<[FilterParamName, string]> = [
    ["dq", filters.q.trim()],
    ["ddevice", filters.deviceId.trim()],
    ["dplatform", filters.platform.trim()],
    ["dstatus", filters.status === "all" ? "" : filters.status],
    ["drole", filters.role === "all" ? "" : filters.role],
  ];
  entries.forEach(([param, value]) => {
    if (value) next.set(param, value);
  });
  return next.toString();
}

/** 草稿态：外部筛选变化时渲染期回填（避免 effect 内 setState），提交时才回写 */
function useFilterDraft(
  filters: DeviceFilterState,
): [DeviceFilterState, (next: DeviceFilterState) => void] {
  const [draft, setDraft] = useState(filters);
  const [lastFilters, setLastFilters] = useState(filters);
  if (filters !== lastFilters) {
    setLastFilters(filters);
    setDraft(filters);
  }
  return [draft, setDraft];
}

/** 关键词 / 设备 ID / 平台三个文本输入 */
function FilterInputs({
  draft,
  onChange,
  content,
}: {
  draft: DeviceFilterState;
  onChange: (next: DeviceFilterState) => void;
  content: DetailContent;
}): React.ReactNode {
  return (
    <>
      <Input
        value={draft.q}
        aria-label={text(content.filterQ)}
        placeholder={text(content.filterQ)}
        onChange={(event) => onChange({ ...draft, q: event.target.value })}
      />
      <Input
        value={draft.deviceId}
        aria-label={text(content.filterDeviceId)}
        placeholder={text(content.filterDeviceId)}
        onChange={(event) => onChange({ ...draft, deviceId: event.target.value })}
      />
      <Input
        value={draft.platform}
        aria-label={text(content.filterPlatform)}
        placeholder={text(content.filterPlatform)}
        onChange={(event) => onChange({ ...draft, platform: event.target.value })}
      />
    </>
  );
}

/** 状态 / 角色两个下拉 */
function FilterSelects({
  draft,
  onChange,
  content,
}: {
  draft: DeviceFilterState;
  onChange: (next: DeviceFilterState) => void;
  content: DetailContent;
}): React.ReactNode {
  return (
    <>
      <Select
        value={draft.status}
        onValueChange={(value) => onChange({ ...draft, status: readStatus(value) })}
      >
        <SelectTrigger aria-label={text(content.filterStatus)}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{text(content.statusAll)}</SelectItem>
          <SelectItem value="active">{text(content.statusActive)}</SelectItem>
          <SelectItem value="suspended">{text(content.statusSuspended)}</SelectItem>
          <SelectItem value="removed">{text(content.statusRemoved)}</SelectItem>
        </SelectContent>
      </Select>
      <Select
        value={draft.role}
        onValueChange={(value) => onChange({ ...draft, role: readRole(value) })}
      >
        <SelectTrigger aria-label={text(content.filterRole)}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{text(content.roleAll)}</SelectItem>
          <SelectItem value="master">{text(content.roleMaster)}</SelectItem>
          <SelectItem value="member">{text(content.roleMember)}</SelectItem>
        </SelectContent>
      </Select>
    </>
  );
}

/** 筛选条：草稿态在组件内维护，提交时才回写调用方与 URL */
export function DeviceFilterBar({
  filters,
  busy,
  content,
  onApply,
}: {
  filters: DeviceFilterState;
  busy: boolean;
  content: DetailContent;
  onApply: (next: DeviceFilterState) => void;
}): React.ReactNode {
  const [draft, setDraft] = useFilterDraft(filters);
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <FilterInputs draft={draft} onChange={setDraft} content={content} />
        <FilterSelects draft={draft} onChange={setDraft} content={content} />
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => onApply(draft)}>
          {text(content.filterApply)}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => {
            setDraft(EMPTY_DEVICE_FILTERS);
            onApply(EMPTY_DEVICE_FILTERS);
          }}
        >
          {text(content.filterReset)}
        </Button>
      </div>
    </div>
  );
}
