/**
 * 权益档位常量（额度计算的最小闭包，P2-01 前置）。
 *
 * 为什么不是「读权益表」：APP 侧 `00_合并口径与基线.md` §3 已冻结档位数值，
 * 而 CP 的权益源（Casdoor 商业化 / `entitlements` 表）尚未接入（`tasks/plan.md` P2 待办）。
 * 本模块只提供**冻结常量 + 单一读取入口**，接入权益源时替换 `resolveEntitlementTier`
 * 的实现即可，调用方不感知。
 *
 * @remarks
 * - `maxPolicies = 1` 是 MVP 配额（APP API-57/58 原文），不是临时占位；
 * - `ruleQuotaLimit` 只约束**自建条目**（源派生条目不计额，C-25）。
 */

/** 档位名称（与 APP 三档一致：免费 / 标准 / 专业） */
export type EntitlementTier = "free" | "plus" | "pro";

/** 自建条目额度上限（APP `00_合并口径与基线.md` §3 冻结值） */
export const RULE_QUOTA_LIMITS = {
  free: 5000,
  plus: 10_000,
  pro: 20_000,
} as const satisfies Record<EntitlementTier, number>;

/** 一账号可拥有的非归档方案数（MVP 冻结值） */
export const MAX_POLICIES = 1;

/** 权益源未接入前的默认档位 */
export const DEFAULT_ENTITLEMENT_TIER: EntitlementTier = "free";

/** 方案名称最小长度（去首尾空白后，按码点计） */
export const POLICY_NAME_MIN = 1;

/** 方案名称最大长度（按码点计） */
export const POLICY_NAME_MAX = 30;

/** 归一到个人可用的档位名（未知值收敛为默认档，不抛错） */
export function normalizeEntitlementTier(value: string | null | undefined): EntitlementTier {
  if (value === "plus" || value === "pro") return value;
  return DEFAULT_ENTITLEMENT_TIER;
}

/** 档位对应的自建条目额度 */
export function ruleQuotaLimit(tier: EntitlementTier = DEFAULT_ENTITLEMENT_TIER): number {
  return RULE_QUOTA_LIMITS[tier];
}

/**
 * 规范化方案名称（去首尾空白 + 校验长度与字符）。
 *
 * @param raw - 客户端提交的名称
 * @returns 规范化后的名称；非法返回 `null`
 */
export function normalizePolicyName(raw: string): string | null {
  const trimmed = raw.trim();
  const length = Array.from(trimmed).length;
  if (length < POLICY_NAME_MIN || length > POLICY_NAME_MAX) return null;
  // 禁止控制字符与换行（C-22 校验表）
  if (containsControlCharacter(trimmed)) return null;
  return trimmed;
}

/** 是否含控制字符（C0 与 DEL；逐码点判断，避免正则里的控制字符字面量） */
function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
