/**
 * 用户列表查询参数构造（从 hook 抽出以降低复杂度）。
 */
import { PAGE_SIZE, type ListFilters } from "./list-filters";

/** 列表 action 入参（与 `adminListUsers` 对齐的结构） */
export interface UserListQuery {
  page: number;
  pageSize: number;
  keyword?: string;
  role?: string;
  loginMethod?: string;
  banned?: boolean;
  emailVerified?: boolean;
  kind?: ListFilters["kind"];
  devices?: ListFilters["devices"];
  policy?: ListFilters["policy"];
  consent?: ListFilters["consent"];
  createdFrom?: string;
  createdTo?: string;
  phoneBound?: boolean;
  phoneVerified?: boolean;
  sortBy: "createdAt";
  sortDirection: "desc";
}

/**
 * 将筛选状态映射为列表请求参数（仅传有效条件）。
 *
 * @param filters - URL 筛选状态
 * @returns action 入参
 */
export function buildUserListQuery(filters: ListFilters): UserListQuery {
  const fields: Record<string, unknown> = {
    keyword: filters.search.trim() || undefined,
    role: optionalString(filters.role),
    loginMethod: optionalString(filters.loginMethod),
    banned: filters.status === "all" ? undefined : filters.status === "banned",
    emailVerified:
      filters.status === "pending" ? false : filters.status === "active" ? true : undefined,
    kind: optionalEnum(filters.kind),
    devices: optionalEnum(filters.devices),
    policy: optionalEnum(filters.policy),
    consent: optionalEnum(filters.consent),
    createdFrom: optionalIso(filters.createdFrom),
    createdTo: optionalIso(filters.createdTo),
    phoneBound: optionalBoolean(filters.phoneBound, "bound"),
    phoneVerified: optionalBoolean(filters.phoneVerified, "verified"),
  };
  return {
    page: filters.page,
    pageSize: PAGE_SIZE,
    ...definedEntries(fields),
    sortBy: "createdAt",
    sortDirection: "desc",
  };
}

/** `all` 视为未筛选 */
function optionalString(value: string): string | undefined {
  return value === "all" ? undefined : value;
}

/** 枚举的 `all` 视为未筛选 */
function optionalEnum<T extends string>(value: T): T | undefined {
  return value === "all" ? undefined : value;
}

/** `all` 视为未筛选，其余映射为布尔 */
function optionalBoolean(value: string, matched: string): boolean | undefined {
  return value === "all" ? undefined : value === matched;
}

/** 空字符串视为未筛选，日期转为 ISO */
function optionalIso(value: string): string | undefined {
  return value ? new Date(value).toISOString() : undefined;
}

/** 去掉 undefined 字段（避免 action 日志出现空键） */
function definedEntries(fields: Record<string, unknown>): Partial<UserListQuery> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Partial<UserListQuery>;
}

/**
 * 重置筛选的默认状态（保留 page=1）。
 *
 * @returns 完整空筛选
 */
export function emptyUserListFilters(): ListFilters {
  return {
    page: 1,
    search: "",
    searchDraft: "",
    role: "all",
    loginMethod: "all",
    status: "all",
    kind: "all",
    devices: "all",
    policy: "all",
    consent: "all",
    createdFrom: "",
    createdTo: "",
    phoneBound: "all",
    phoneVerified: "all",
  };
}
