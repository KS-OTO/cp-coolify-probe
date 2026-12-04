/**
 * 用户列表筛选条件（身份 + APP 业务聚合）。
 *
 * 独立成文件的原因：`users.ts` 已超过 500 行；筛选逻辑与查询构建分离，
 * 便于单测与复杂度控制。
 */
import {
  and,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  notLike,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { userAdminIndex } from "@/db/schema/user-admin-index";
import { users } from "@/db/schema/users";

/** 软删除用户 email 匿名化模式（契约 §5.12 DELETED 终态） */
export const DELETED_EMAIL_PATTERN = "deleted-%@deleted.local";

/** 用户列表查询入参 */
export interface ListUsersParams {
  page: number;
  pageSize: number;
  search: string | undefined;
  role: string[] | undefined;
  banned: boolean | undefined;
  loginMethod: string | undefined;
  /** 手机号绑定筛选：true=已绑定，false=未绑定（undefined 不筛选） */
  phoneBound?: boolean | undefined;
  /** 手机号验证筛选：true=已验证；false=已绑定但未验证（undefined 不筛选） */
  phoneVerified?: boolean | undefined;
  /** 邮箱验证筛选：true=已验证；false=待邮箱验证（undefined 不筛选） */
  emailVerified?: boolean | undefined;
  /** 身份类型：staff=可进后台；app=有 APP 业务痕迹 */
  kind?: "all" | "staff" | "app" | undefined;
  /** 设备筛选 */
  devices?: "any" | "none" | "active" | undefined;
  /** 防护配置筛选 */
  policy?: "active" | "archived" | "none" | undefined;
  /** 统计同意筛选 */
  consent?: "granted" | "revoked" | "none" | undefined;
  /** 最近认证时间下界（含） */
  lastAuthFrom?: Date | undefined;
  /** 最近认证时间上界（含） */
  lastAuthTo?: Date | undefined;
  /** 建档时间下界（含） */
  createdFrom?: Date | undefined;
  /** 建档时间上界（含） */
  createdTo?: Date | undefined;
  sortBy: string | undefined;
  sortDirection: "asc" | "desc" | undefined;
}

/**
 * 关键词条件（邮箱 / 姓名 / 手机号）。
 *
 * 手机号匹配前归一输入：去非数字、去 CN 国家码（`+86`），与存储形态
 * `phone_number` 一致；数字片段少于 3 位时不参与手机号匹配（避免全表命中）。
 */
function buildKeywordCondition(search: string): SQL {
  const like = `%${search}%`;
  const digits = search.replace(/\D/g, "").replace(/^86(?=1\d{10}$)/, "");
  const phoneMatchers: SQL[] = digits.length >= 3 ? [ilike(users.phoneNumber, `%${digits}%`)] : [];
  return or(
    ilike(users.name, like),
    ilike(users.email ?? "", like),
    ilike(users.id, like),
    ...phoneMatchers,
  )!;
}

/** 手机号维度条件（绑定状态 / 验证状态） */
function buildPhoneConditions(
  phoneBound: boolean | undefined,
  phoneVerified: boolean | undefined,
): SQL[] {
  const conditions: SQL[] = [];
  if (phoneBound !== undefined) {
    conditions.push(phoneBound ? isNotNull(users.phoneNumber) : isNull(users.phoneNumber));
  }
  if (phoneVerified !== undefined) {
    // 「未验证」口径 = 已绑定但未验证（未绑定用户归 phoneBound 筛选）
    conditions.push(
      phoneVerified
        ? eq(users.phoneNumberVerified, true)
        : and(isNotNull(users.phoneNumber), eq(users.phoneNumberVerified, false))!,
    );
  }
  return conditions;
}

/** 身份/凭证维度条件 */
function identityFilterClauses(params: ListUsersParams): SQL[] {
  const {
    search,
    role,
    banned,
    loginMethod,
    phoneBound,
    phoneVerified,
    emailVerified,
    createdFrom,
    createdTo,
  } = params;
  const conditions: SQL[] = [];
  // 默认排除 DELETED 终态用户（匿名化 email 标记）
  conditions.push(notLike(users.email ?? "", DELETED_EMAIL_PATTERN));
  if (search) conditions.push(buildKeywordCondition(search));
  if (role && role.length > 0) conditions.push(inArray(users.role, role));
  if (banned !== undefined) conditions.push(eq(users.banned, banned));
  if (loginMethod) conditions.push(eq(users.lastLoginMethod, loginMethod));
  if (emailVerified !== undefined) conditions.push(eq(users.emailVerified, emailVerified));
  conditions.push(...buildPhoneConditions(phoneBound, phoneVerified));
  if (createdFrom) conditions.push(gte(users.createdAt, createdFrom));
  if (createdTo) conditions.push(lte(users.createdAt, createdTo));
  return conditions;
}

/** 身份类型 + 设备维度 */
function kindDeviceClauses(params: ListUsersParams): SQL[] {
  const { kind, devices } = params;
  const conditions: SQL[] = [];
  if (kind === "staff") conditions.push(eq(users.role, "admin"));
  if (kind === "app") conditions.push(eq(userAdminIndex.hasApp, true));
  if (devices === "active") conditions.push(gt(userAdminIndex.activeDevices, 0));
  if (devices === "none") conditions.push(eq(userAdminIndex.totalDevices, 0));
  return conditions;
}

/** 防护配置 + 统计同意维度 */
function policyConsentClauses(params: ListUsersParams): SQL[] {
  const { policy, consent } = params;
  const conditions: SQL[] = [];
  if (policy === "active" || policy === "archived") {
    conditions.push(eq(userAdminIndex.policyStatus, policy));
  }
  if (policy === "none") conditions.push(isNull(userAdminIndex.policyId));
  if (consent === "granted") conditions.push(gt(userAdminIndex.consentGranted, 0));
  if (consent === "revoked") conditions.push(gt(userAdminIndex.consentRevoked, 0));
  if (consent === "none") {
    conditions.push(sql`${userAdminIndex.consentGranted} + ${userAdminIndex.consentRevoked} = 0`);
  }
  return conditions;
}

/** 最近认证时间维度 */
function lastAuthClauses(params: ListUsersParams): SQL[] {
  const conditions: SQL[] = [];
  if (params.lastAuthFrom) conditions.push(gte(users.lastAuthAt, params.lastAuthFrom));
  if (params.lastAuthTo) conditions.push(lte(users.lastAuthAt, params.lastAuthTo));
  return conditions;
}

/** APP 业务聚合维度条件 */
function appFilterClauses(params: ListUsersParams): SQL[] {
  return [
    ...kindDeviceClauses(params),
    ...policyConsentClauses(params),
    ...lastAuthClauses(params),
  ];
}

/** 构建用户列表 WHERE 筛选条件 */
export function buildUserFilters(params: ListUsersParams): SQL[] {
  return [...identityFilterClauses(params), ...appFilterClauses(params)];
}
