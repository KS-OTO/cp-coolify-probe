/**
 * 外部角色 claim 归一化（契约 v2.2.5 C16）。
 *
 * 独立模块：`oauth-hooks.ts` 已达 500 行门限，且本逻辑是纯函数、零依赖，
 * 单独放置便于表驱动单测。
 *
 * @remarks
 * - Casdoor 的 `id_token.roles` 是**对象数组**（`{owner,name,displayName,…}`），
 *   而 `userinfo` 端点返回字符串数组——同一账号两条通道形状不同。
 *   仅接受字符串会让对象形状的角色被静默过滤为空，登录判定必然
 *   `OAUTH_ROLE_NOT_CONFIGURED`（d1 实测，2026-11-25）。
 */

import { asRecord } from "@/lib/json";

/** 角色来源（provider `role_claim`） */
export type RoleClaim = "roles" | "type" | "none";

/** 对象形状 claim 中可作角色名的键（按优先级） */
const ROLE_NAME_KEYS = ["name", "role"] as const;

/**
 * 把单个角色 claim 归一化为角色名。
 *
 * @param value - claim 数组元素
 * @returns 角色名；无法解析时 `null`
 */
function normalizeRoleClaim(value: unknown): string | null {
  if (typeof value === "string") return value.length > 0 ? value : null;
  if (typeof value !== "object" || value === null) return null;
  const record = asRecord(value);
  for (const key of ROLE_NAME_KEYS) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.length > 0) return candidate;
  }
  return null;
}

/**
 * 按 role_claim 从 userinfo/id_token 提取外部角色数组。
 *
 * @param roleClaim - `roles`（数组 claim）/`type`（单值）/`none`（不判定）
 * @param profile - IdP profile（`roles` 可为字符串、字符串数组或对象数组）
 * @returns 角色名数组（不可解析项丢弃）
 */
export function extractExternalRoles(
  roleClaim: RoleClaim,
  profile: Record<string, unknown>,
): string[] {
  if (roleClaim === "none") return [];
  if (roleClaim === "type") {
    return typeof profile.type === "string" ? [profile.type] : [];
  }
  // roles：OIDC roles claim（字符串/对象数组；兼容单值字符串——部分 IdP 返回标量）
  if (typeof profile.roles === "string") return [profile.roles];
  if (Array.isArray(profile.roles)) {
    return profile.roles.map(normalizeRoleClaim).filter((role): role is string => role !== null);
  }
  return [];
}
