/**
 * 规则条目规范化（APP `03_防护方案与策略对象.md` §1.5）。
 *
 * 端侧可传 `pattern` 或 `domain`，服务端统一归一为 `pattern` + `entryType`：
 * - 黑名单接受 `domain` / `wildcard` / `regex` / `adblock`；
 * - 白名单只接受 `domain` / `wildcard`（`regex`/`adblock` 一律 `EC-20`，避免白名单放行整段正则）；
 * - 归一化只做大小写、协议前缀、路径与端口剥离，不改写通配语义；
 * - 语法非法返回原因，由调用方映射 422 `EC-20`。
 */

/** 条目类型 */
export type NormalizedEntryType = "domain" | "wildcard" | "regex" | "adblock";

/** 规范化结果 */
export type PatternNormalization =
  | { ok: true; pattern: string; entryType: NormalizedEntryType }
  | { ok: false; reason: "empty" | "too_long" | "syntax" | "type_not_allowed" };

/** 域名最大长度（RFC 1035） */
const DOMAIN_MAX_LENGTH = 253;
/** 通配/正则条目的最大长度 */
const PATTERN_MAX_LENGTH = 1024;

/** 域名标签：字母数字开头结尾，中段可含 `-` */
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** 剥离协议、路径、端口、尾部点 */
function stripAddress(raw: string): string {
  let value = raw.trim().toLowerCase();
  const scheme = value.indexOf("://");
  if (scheme >= 0) value = value.slice(scheme + 3);
  else if (value.startsWith("//")) value = value.slice(2);
  const pathStart = value.search(/[/?#]/);
  if (pathStart >= 0) value = value.slice(0, pathStart);
  const portStart = value.lastIndexOf(":");
  if (portStart > 0) value = value.slice(0, portStart);
  return value.replace(/\.$/, "");
}

/** 是否为合法域名（至少两级标签） */
export function isValidDomain(value: string): boolean {
  if (value.length === 0 || value.length > DOMAIN_MAX_LENGTH) return false;
  const labels = value.split(".");
  if (labels.length < 2) return false;
  return labels.every((label) => DOMAIN_LABEL.test(label));
}

/** 是否为合法通配（`*` 必须独占一个标签） */
function isValidWildcard(value: string): boolean {
  if (value.length === 0 || value.length > DOMAIN_MAX_LENGTH) return false;
  const labels = value.split(".");
  if (labels.length < 2) return false;
  return labels.every((label) => label === "*" || DOMAIN_LABEL.test(label));
}

/**
 * 规范化条目值。
 *
 * @param raw - 端侧原始 `pattern` 或 `domain`
 * @param kind - 列表类别（白名单限制类型）
 * @param declaredType - 端侧显式声明的类型（缺省按语法推断）
 * @returns 规范化结果或失败原因
 */
export function normalizePattern(
  raw: string,
  kind: "blacklist" | "whitelist",
  declaredType?: string,
): PatternNormalization {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: false, reason: "empty" };
  if (trimmed.length > PATTERN_MAX_LENGTH) return { ok: false, reason: "too_long" };

  const entryType = declaredType ?? inferType(trimmed);
  if (kind === "whitelist" && !WHITELIST_TYPES.has(entryType)) {
    return { ok: false, reason: "type_not_allowed" };
  }

  switch (entryType) {
    case "regex":
      return normalizeRegex(trimmed);
    case "adblock":
      return normalizeAdblock(trimmed);
    case "wildcard":
      return normalizeWildcard(trimmed);
    default:
      return normalizeDomain(trimmed);
  }
}

/** 白名单只允许域名与通配（C-22：regex / adblock 属黑名单专用） */
const WHITELIST_TYPES: ReadonlySet<string> = new Set(["domain", "wildcard"]);

/** 正则条目：校验可编译性（不执行、不缓存） */
function normalizeRegex(value: string): PatternNormalization {
  const body = value.startsWith("/") && value.endsWith("/") ? value.slice(1, -1) : value;
  if (body.length === 0 || !canCompile(body)) return { ok: false, reason: "syntax" };
  return { ok: true, pattern: `/${body}/`, entryType: "regex" };
}

/** adblock 条目：必须保留 `||` / `^` / `*` 标记 */
function normalizeAdblock(value: string): PatternNormalization {
  const normalized = value.toLowerCase().replace(/\s+/gu, "");
  if (!normalized.includes("||") && !normalized.includes("^") && !normalized.includes("*")) {
    return { ok: false, reason: "syntax" };
  }
  return { ok: true, pattern: normalized, entryType: "adblock" };
}

/** 通配条目：剥壳后必须是合法的通配域名 */
function normalizeWildcard(value: string): PatternNormalization {
  const address = stripAddress(value);
  if (!isValidWildcard(address)) return { ok: false, reason: "syntax" };
  return { ok: true, pattern: address, entryType: "wildcard" };
}

/** 域名条目：剥壳后必须是合法域名 */
function normalizeDomain(value: string): PatternNormalization {
  const address = stripAddress(value);
  if (!isValidDomain(address)) return { ok: false, reason: "syntax" };
  return { ok: true, pattern: address, entryType: "domain" };
}

/** 能否编译为正则（`new` 结果参与判断，避免 no-new） */
function canCompile(source: string): boolean {
  try {
    return new RegExp(source) instanceof RegExp;
  } catch {
    return false;
  }
}

/** 按语法推断类型 */
function inferType(value: string): NormalizedEntryType {
  if (value.startsWith("/") && value.endsWith("/") && value.length > 2) return "regex";
  if (value.includes("||") || value.includes("^")) return "adblock";
  if (value.includes("*")) return "wildcard";
  return "domain";
}
