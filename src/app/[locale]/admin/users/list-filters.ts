import { nonEmpty } from "@/lib/text";
/**
 * 用户列表页 URL 筛选状态（单一来源）。
 *
 * 用户故事：作为平台管理员，我希望搜索与角色 / 登录方式 / 状态 / 手机号筛选
 * 可刷新保持、可深链分享，因此列表状态必须与 URL query 双向同步。
 *
 * @remarks
 * 本模块只做纯函数解析 / 序列化，不触达 React；页面与测试共用同一实现。
 */

/** 角色筛选值：all 表示不过滤（v2.2 角色目录：预置 3 角色 + 自定义角色，A-71 去硬编码） */
export type RoleFilter = string;

/** 登录方式筛选值：all 表示不过滤（A-72：候选来自 oauth_providers 表 + email 凭证） */
export type LoginMethodFilter = string;

/** 账号状态筛选值（v2.2） */
export type StatusFilter = "all" | "active" | "pending" | "banned";

/** 身份类型筛选值（cp#181：员工 / APP / 全部） */
export type KindFilter = "all" | "staff" | "app";

/** 设备筛选值 */
export type DeviceFilter = "all" | "active" | "none";

/** 防护配置筛选值 */
export type PolicyFilter = "all" | "active" | "archived" | "none";

/** 统计同意筛选值 */
export type ConsentFilter = "all" | "granted" | "revoked" | "none";

/** 手机号绑定筛选值（Phase 5） */
export type PhoneBoundFilter = "all" | "bound" | "unbound";

/** 手机号验证筛选值（Phase 5；unverified 口径=已绑定但未验证） */
export type PhoneVerifiedFilter = "all" | "verified" | "unverified";

/** 列表每页条数 */
export const PAGE_SIZE = 20;

/** 列表筛选状态（URL 双向同步；合并为单一对象——react-doctor prefer-useReducer） */
export interface ListFilters {
  page: number;
  search: string;
  searchDraft: string;
  role: RoleFilter;
  loginMethod: LoginMethodFilter;
  status: StatusFilter;
  kind: KindFilter;
  devices: DeviceFilter;
  policy: PolicyFilter;
  consent: ConsentFilter;
  createdFrom: string;
  createdTo: string;
  phoneBound: PhoneBoundFilter;
  phoneVerified: PhoneVerifiedFilter;
}

/** 页码解析：非法/非正数回退 1 */
export function parsePage(raw: string | null): number {
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** 兼容旧深链的 role 解析：role=user（v2.1 废弃）别名映射为 normal-user；其余目录角色原样透传 */
export function parseRoleFilter(raw: string | null): RoleFilter {
  if (!raw) return "all";
  if (raw === "user") return "normal-user";
  return raw;
}

/** 登录方式筛选解析：任意 providerId / email 原样透传（目录校验在筛选下拉的选项来源） */
export function parseLoginMethodFilter(raw: string | null): LoginMethodFilter {
  return nonEmpty(raw, "all");
}

/** 账号状态筛选解析：未知值回退 all */
export function parseStatusFilter(raw: string | null): StatusFilter {
  if (raw === "active" || raw === "pending" || raw === "banned") return raw;
  return "all";
}

/** 身份类型筛选解析：未知值回退 all */
export function parseKindFilter(raw: string | null): KindFilter {
  if (raw === "staff" || raw === "app") return raw;
  return "all";
}

/** 设备筛选解析 */
export function parseDeviceFilter(raw: string | null): DeviceFilter {
  if (raw === "active" || raw === "none") return raw;
  return "all";
}

/** 防护配置筛选解析 */
export function parsePolicyFilter(raw: string | null): PolicyFilter {
  if (raw === "active" || raw === "archived" || raw === "none") return raw;
  return "all";
}

/** 统计同意筛选解析 */
export function parseConsentFilter(raw: string | null): ConsentFilter {
  if (raw === "granted" || raw === "revoked" || raw === "none") return raw;
  return "all";
}

/** 手机号绑定筛选解析：未知值回退 all */
export function parsePhoneBoundFilter(raw: string | null): PhoneBoundFilter {
  if (raw === "bound" || raw === "unbound") return raw;
  return "all";
}

/** 手机号验证筛选解析：未知值回退 all */
export function parsePhoneVerifiedFilter(raw: string | null): PhoneVerifiedFilter {
  if (raw === "verified" || raw === "unverified") return raw;
  return "all";
}

/**
 * URL query → 列表筛选状态（OCR-B3）。
 *
 * 兼容旧深链：`role=user`（v2.1 废弃角色）别名映射为 normal-user，
 * 而非回退 all（旧书签/分享链接可继续直达）。
 *
 * @param searchParams - 当前地址栏 query
 * @returns 解析后的列表筛选状态（searchDraft 与 search 同源）
 */
export function filtersFromSearchParams(searchParams: URLSearchParams): ListFilters {
  const search = searchParams.get("search") ?? "";
  return {
    page: parsePage(searchParams.get("page")),
    search,
    searchDraft: search,
    role: parseRoleFilter(searchParams.get("role")),
    loginMethod: parseLoginMethodFilter(searchParams.get("loginMethod")),
    status: parseStatusFilter(searchParams.get("status")),
    kind: parseKindFilter(searchParams.get("kind")),
    devices: parseDeviceFilter(searchParams.get("devices")),
    policy: parsePolicyFilter(searchParams.get("policy")),
    consent: parseConsentFilter(searchParams.get("consent")),
    createdFrom: searchParams.get("createdFrom") ?? "",
    createdTo: searchParams.get("createdTo") ?? "",
    phoneBound: parsePhoneBoundFilter(searchParams.get("phoneBound")),
    phoneVerified: parsePhoneVerifiedFilter(searchParams.get("phoneVerified")),
  };
}

/**
 * 列表筛选状态 → URL query 字符串（默认值不落 URL，保持地址栏干净）。
 *
 * @param filters - 当前筛选状态
 * @returns 不含 `?` 的 query 串（无筛选时为空串）
 */
// oxlint-disable-next-line complexity -- URL 序列化逐字段，拆分会把默认值规则拆散
export function filtersToSearchParams(filters: ListFilters): string {
  const params = new URLSearchParams();
  if (filters.page > 1) params.set("page", String(filters.page));
  if (filters.search) params.set("search", filters.search);
  if (filters.role !== "all") params.set("role", filters.role);
  if (filters.loginMethod !== "all") params.set("loginMethod", filters.loginMethod);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.kind !== "all") params.set("kind", filters.kind);
  if (filters.devices && filters.devices !== "all") params.set("devices", filters.devices);
  if (filters.policy && filters.policy !== "all") params.set("policy", filters.policy);
  if (filters.consent && filters.consent !== "all") params.set("consent", filters.consent);
  if (filters.createdFrom) params.set("createdFrom", filters.createdFrom);
  if (filters.createdTo) params.set("createdTo", filters.createdTo);
  if (filters.phoneBound !== "all") params.set("phoneBound", filters.phoneBound);
  if (filters.phoneVerified !== "all") params.set("phoneVerified", filters.phoneVerified);
  return params.toString();
}
