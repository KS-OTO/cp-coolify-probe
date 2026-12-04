"use client";

import type { ReactNode } from "react";

import { useIntlayer } from "next-intlayer";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  parseConsentFilter,
  parseDeviceFilter,
  parseKindFilter,
  parsePhoneBoundFilter,
  parsePhoneVerifiedFilter,
  parsePolicyFilter,
  parseStatusFilter,
  type ListFilters,
} from "./list-filters";
import type { RoleOption } from "./user-dialogs";

/** 单个筛选下拉（受控；变更即回到第 1 页由调用方负责） */
function FilterSelect({
  value,
  ariaLabel,
  width,
  onChange,
  children,
}: {
  value: string;
  ariaLabel: string;
  width: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={`w-full ${width}`} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{children}</SelectContent>
    </Select>
  );
}

/**
 * 列表筛选控件：角色 / 登录方式 / 状态 / 手机号绑定 / 手机号验证五个下拉。
 *
 * 变更统一回到第 1 页并写回 URL（由父级 applyFilters 负责）。
 *
 * @param props - 组件属性
 * @param props.filters - 当前筛选值（受控）
 * @param props.onFilterChange - 筛选变更回调
 * @returns 筛选下拉组
 */
// oxlint-disable-next-line max-lines-per-function -- 五个同构受控下拉（角色/登录方式/状态/手机绑定/验证）各自带三语词条，再拆只剩 props 透传
export function UserFilterSelects({
  filters,
  onFilterChange,
  roleOptions,
  loginMethodOptions,
}: {
  filters: Pick<
    ListFilters,
    | "role"
    | "loginMethod"
    | "status"
    | "kind"
    | "devices"
    | "policy"
    | "consent"
    | "phoneBound"
    | "phoneVerified"
  >;
  onFilterChange: (patch: Partial<ListFilters>) => void;
  /** A-71：角色目录（含自定义；禁用角色后缀标注） */
  roleOptions: RoleOption[];
  /** A-72：登录方式候选（email 凭证 + oauth_providers 表） */
  loginMethodOptions: Array<{ id: string; label: string }>;
}) {
  const content = useIntlayer("admin-users");
  const shared = useIntlayer("admin-pages");
  return (
    <>
      <FilterSelect
        value={filters.kind}
        ariaLabel={String(content.colKind)}
        width="sm:w-[140px]"
        onChange={(value) => onFilterChange({ kind: parseKindFilter(value), page: 1 })}
      >
        <SelectItem value="all">{content.filterAllKind}</SelectItem>
        <SelectItem value="staff">{content.kindStaff}</SelectItem>
        <SelectItem value="app">{content.kindApp}</SelectItem>
      </FilterSelect>
      <FilterSelect
        value={filters.devices}
        ariaLabel={String(content.filterDevices)}
        width="sm:w-[150px]"
        onChange={(value) => onFilterChange({ devices: parseDeviceFilter(value), page: 1 })}
      >
        <SelectItem value="all">{content.filterAllDevices}</SelectItem>
        <SelectItem value="active">{content.deviceActive}</SelectItem>
        <SelectItem value="none">{content.deviceNone}</SelectItem>
      </FilterSelect>
      <FilterSelect
        value={filters.policy}
        ariaLabel={String(content.filterPolicy)}
        width="sm:w-[150px]"
        onChange={(value) => onFilterChange({ policy: parsePolicyFilter(value), page: 1 })}
      >
        <SelectItem value="all">{content.filterAllPolicy}</SelectItem>
        <SelectItem value="active">{content.policyActive}</SelectItem>
        <SelectItem value="archived">{content.policyArchived}</SelectItem>
        <SelectItem value="none">{content.policyNone}</SelectItem>
      </FilterSelect>
      <FilterSelect
        value={filters.consent}
        ariaLabel={String(content.filterConsent)}
        width="sm:w-[150px]"
        onChange={(value) => onFilterChange({ consent: parseConsentFilter(value), page: 1 })}
      >
        <SelectItem value="all">{content.filterAllConsent}</SelectItem>
        <SelectItem value="granted">{content.consentGrantedOption}</SelectItem>
        <SelectItem value="revoked">{content.consentRevokedOption}</SelectItem>
        <SelectItem value="none">{content.consentNoneOption}</SelectItem>
      </FilterSelect>
      <FilterSelect
        value={filters.role}
        ariaLabel={String(content.colRole)}
        width="sm:w-[200px]"
        onChange={(value) => onFilterChange({ role: value, page: 1 })}
      >
        <SelectItem value="all">{shared["admin-pages.allRoles"]}</SelectItem>
        {roleOptions.map((option) => (
          <SelectItem key={option.name} value={option.name}>
            {option.enabled ? option.name : `${option.name}${content.optionDisabled}`}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        value={filters.loginMethod}
        ariaLabel={String(content.colLoginMethod)}
        width="sm:w-[180px]"
        onChange={(value) => onFilterChange({ loginMethod: value, page: 1 })}
      >
        <SelectItem value="all">{content.filterAllLoginMethods}</SelectItem>
        {loginMethodOptions.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.label}
          </SelectItem>
        ))}
      </FilterSelect>
      <FilterSelect
        value={filters.status}
        ariaLabel={String(content.colStatus)}
        width="sm:w-[140px]"
        onChange={(value) => onFilterChange({ status: parseStatusFilter(value), page: 1 })}
      >
        <SelectItem value="all">{content.filterAllStatus}</SelectItem>
        <SelectItem value="active">{content.optionStatusActive}</SelectItem>
        <SelectItem value="pending">{content.optionStatusPending}</SelectItem>
        <SelectItem value="banned">{content.optionStatusBanned}</SelectItem>
      </FilterSelect>
      <FilterSelect
        value={filters.phoneBound}
        ariaLabel={String(content.filterPhoneBound)}
        width="sm:w-[150px]"
        onChange={(value) => onFilterChange({ phoneBound: parsePhoneBoundFilter(value), page: 1 })}
      >
        <SelectItem value="all">{content.filterAllPhoneBound}</SelectItem>
        <SelectItem value="bound">{content.optionPhoneBound}</SelectItem>
        <SelectItem value="unbound">{content.optionPhoneUnbound}</SelectItem>
      </FilterSelect>
      <FilterSelect
        value={filters.phoneVerified}
        ariaLabel={String(content.filterPhoneVerified)}
        width="sm:w-[150px]"
        onChange={(value) =>
          onFilterChange({ phoneVerified: parsePhoneVerifiedFilter(value), page: 1 })
        }
      >
        <SelectItem value="all">{content.filterAllPhoneVerified}</SelectItem>
        <SelectItem value="verified">{content.phoneVerified}</SelectItem>
        <SelectItem value="unverified">{content.phoneUnverified}</SelectItem>
      </FilterSelect>
    </>
  );
}
