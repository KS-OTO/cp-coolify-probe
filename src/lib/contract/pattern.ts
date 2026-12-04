/**
 * 域名/正则条目规范化（契约 C-25，`03` 册「规范化九步」）。
 *
 * 顺序固定，任一步失败即返回原因码（路由层映射 `422 EC-20` / `EC-55`）：
 * 1. `trim`；
 * 2. 拒绝内部空白（`example.com ` 合法，`exa mple.com` 非法）；
 * 3. 小写化（ASCII 范围；国际化域名交给第 4 步）；
 * 4. IDNA2008 → punycode（存 `xn--` 形式，用 `URL` 的 host 规范化实现）；
 * 5. 去掉**一个**尾点（`example.com.` → `example.com`；`example.com..` 非法）；
 * 6. 拒绝 scheme / 路径 / 端口 / 查询串 / `user@` / 中段通配；
 * 7. 通配只允许 `*.` 前缀且至少 2 级（`*.example.com` 合法，`*.com` 非法）；
 * 8. 正则只允许黑名单，长度 ≤512，且不得含 RE2 不支持的构造；
 * 9. 去重键 = `kind + entryType + value`（黑白互斥由调用方用同键判定）。
 *
 * @remarks
 * - 本模块零外部依赖（`URL` 由运行时提供），可直接 `bun test` 运行。
 * - RE2 的权威编译在服务端落地时执行；此处只挡「明显无法编译」与「RE2 不支持」的
 *   构造（回引用、前后瞻），避免把不可移植的正则写进策略。
 */

/** 条目类别 */
export type EntryKind = "blacklist" | "whitelist";

/** 条目类型 */
export type EntryType = "domain" | "wildcard" | "regex";

/** 规范化失败原因（稳定码，供 `data.reason` 使用） */
export type PatternFailureReason =
  | "empty"
  | "too_long"
  | "internal_whitespace"
  | "scheme"
  | "path_or_port"
  | "query_or_fragment"
  | "userinfo"
  | "trailing_dot"
  | "wildcard_position"
  | "wildcard_depth"
  | "label_invalid"
  | "idn_failed"
  | "regex_on_whitelist"
  | "regex_too_long"
  | "regex_unsupported"
  | "regex_invalid";

/** 规范化输入 */
export interface PatternInput {
  /** 条目类别 */
  kind: EntryKind;
  /** 条目类型 */
  entryType: EntryType;
  /** 原始 pattern（客户端输入） */
  pattern: string;
}

/** 规范化结果 */
export type PatternResult =
  | { ok: true; value: string }
  | { ok: false; reason: PatternFailureReason; field: "pattern" };

/** 域名/通配最大长度（`03` 册：pattern ≤512 字符） */
export const MAX_PATTERN_LENGTH = 512;

/** 正则最大长度 */
export const MAX_REGEX_LENGTH = 512;

/** 单标签最大长度（DNS 规范） */
const MAX_LABEL_LENGTH = 63;

/** 允许的标签字符（punycode 后） */
const LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** RE2 不支持、必须拒绝的构造 */
const RE2_UNSUPPORTED = [/\\[1-9]/, /\(\?<?[=!]/, /\(\?P?</, /\\k</, /\(\?>/];

/**
 * 规范化条目 pattern。
 *
 * @param input - 类别/类型/原始 pattern
 * @returns 成功时的规范化值，或失败原因
 */
export function normalizePattern(input: PatternInput): PatternResult {
  const { kind, entryType, pattern } = input;

  if (entryType === "regex") {
    return normalizeRegex(kind, pattern);
  }

  const trimmed = pattern.trim();
  const syntaxReason = checkSyntax(trimmed);
  if (syntaxReason !== null) return fail(syntaxReason);

  const isWildcard = trimmed.startsWith("*.");
  const host = isWildcard ? trimmed.slice(2) : trimmed;
  if (host === "") return fail("label_invalid");
  if (!host.endsWith(".")) return normalizeHost(kind, entryType, host, isWildcard);

  // 只允许一个尾点；`..` 由「去掉一个尾点后仍以点结尾」识别
  const withoutDot = host.slice(0, -1);
  if (withoutDot.endsWith(".")) return fail("trailing_dot");
  return normalizeHost(kind, entryType, withoutDot, isWildcard);
}

/**
 * 禁用子串 → 失败原因（顺序即优先级：`://` 必须先于 `:` 判定）。
 */
const FORBIDDEN_SUBSTRINGS: ReadonlyArray<readonly [string, PatternFailureReason]> = [
  ["://", "scheme"],
  ["@", "userinfo"],
  ["?", "query_or_fragment"],
  ["#", "query_or_fragment"],
  ["/", "path_or_port"],
  [":", "path_or_port"],
];

/**
 * 词法筛查（步骤 1~6）：空白、长度、scheme/query/userinfo、通配位置。
 *
 * @param trimmed - 已 trim 的原始 pattern
 * @returns 首个失败原因，或 null（通过）
 */
function checkSyntax(trimmed: string): PatternFailureReason | null {
  if (trimmed === "") return "empty";
  if (/\s/.test(trimmed)) return "internal_whitespace";
  if (trimmed.length > MAX_PATTERN_LENGTH) return "too_long";
  for (const [token, reason] of FORBIDDEN_SUBSTRINGS) {
    if (trimmed.includes(token)) return reason;
  }
  if (trimmed.includes("*") && !trimmed.startsWith("*.")) return "wildcard_position";
  return null;
}

/**
 * 主机部分规范化（步骤 3~7）。
 *
 * @param kind - 类别
 * @param entryType - 类型
 * @param host - 已去通配前缀与尾点的主机
 * @param isWildcard - 是否通配
 * @returns 规范化结果
 */
function normalizeHost(
  _kind: EntryKind,
  _entryType: EntryType,
  host: string,
  isWildcard: boolean,
): PatternResult {
  const lowered = host.toLowerCase();
  const ascii = toAsciiHost(lowered);
  if (ascii === null) return fail("idn_failed");

  const labels = ascii.split(".");
  if (labels.some((label) => label === "")) return fail("label_invalid");
  if (labels.some((label) => label.length > MAX_LABEL_LENGTH)) return fail("label_invalid");
  if (labels.some((label) => !LABEL_PATTERN.test(label))) return fail("label_invalid");
  if (isWildcard && labels.length < 2) return fail("wildcard_depth");
  if (labels.length < 1) return fail("label_invalid");

  const value = isWildcard ? `*.${ascii}` : ascii;
  if (value.length > MAX_PATTERN_LENGTH) return fail("too_long");
  return { ok: true, value };
}

/**
 * 把可能含 Unicode 的主机转成 punycode（IDNA2008 由运行时 IDNA 实现）。
 *
 * @param host - 小写主机
 * @returns ASCII 主机，或 null（非法）
 */
function toAsciiHost(host: string): string | null {
  // 纯 ASCII 直接通过，避免无谓的 URL 解析
  if (/^[a-z0-9.-]+$/.test(host)) return host;
  try {
    const url = new URL(`https://${host}/`);
    const ascii = url.hostname;
    // URL 会把非法字符静默丢弃或转义，回验避免 `exa mple` 变成 `example`
    if (ascii === "" || ascii.includes(" ")) return null;
    return ascii;
  } catch {
    return null;
  }
}

/**
 * 正则条目规范化（步骤 8）。
 *
 * @param kind - 类别（正则只允许黑名单）
 * @param pattern - 原始正则
 * @returns 规范化结果
 */
function normalizeRegex(kind: EntryKind, pattern: string): PatternResult {
  if (kind === "whitelist") return fail("regex_on_whitelist");
  const trimmed = pattern.trim();
  if (trimmed === "") return fail("empty");
  if (trimmed.length > MAX_REGEX_LENGTH) return fail("regex_too_long");
  if (RE2_UNSUPPORTED.some((rule) => rule.test(trimmed))) return fail("regex_unsupported");
  if (!isCompilable(trimmed)) return fail("regex_invalid");
  return { ok: true, value: trimmed };
}

/**
 * 是否可被 JS 正则引擎编译（仅用于语法校验，不保留编译结果）。
 *
 * @param source - 正则源码
 * @returns 是否可编译
 */
function isCompilable(source: string): boolean {
  try {
    RegExp(source, "u");
    return true;
  } catch {
    return false;
  }
}

/**
 * 构造失败结果。
 *
 * @param reason - 失败原因
 * @returns 失败结果
 */
function fail(reason: PatternFailureReason): PatternResult {
  return { ok: false, reason, field: "pattern" };
}

/**
 * 去重键（步骤 9）：同集合同类别同类型同值视为同一条目。
 *
 * @param kind - 类别
 * @param entryType - 类型
 * @param value - 规范化后的值
 * @returns 去重键
 */
export function entryDedupeKey(kind: EntryKind, entryType: EntryType, value: string): string {
  return `${kind}\u0000${entryType}\u0000${value}`;
}
