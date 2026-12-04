import { asRecord, jsonField } from "@/lib/json";

/**
 * 网络策略上游字段校验（P2-04，APP API-49）。
 *
 * 覆盖 `upstreams` / `upstreamMode` / `bootstrapDns` / `fallbackUpstreams`；
 * IP 字面量判定复用 `./network-policy` 的 {@link isIpLiteral}。
 */
import {
  NETWORK_POLICY_LIMITS,
  isIpLiteral,
  type DnsMode,
  type NetworkPolicyProblem,
  type ResolutionMode,
  type UpstreamEntry,
  type UpstreamMode,
} from "./network-policy";

/**
 * 判定 IPv4 字面量。
 *
 * @param value - 待判定字符串
 * @returns 是否合法 IPv4
 */
export function isIpv4(value: string): boolean {
  return value.includes(".") && isIpLiteral(value);
}

/**
 * 判定 IPv6 字面量。
 *
 * @param value - 待判定字符串
 * @returns 是否合法 IPv6
 */
export function isIpv6(value: string): boolean {
  return value.includes(":") && isIpLiteral(value);
}

/**
 * 宽松取字符串数组（`system` 下的占位字段原样保存）。
 *
 * @param value - 原始值
 * @returns 仅保留字符串项
 */
export function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

/**
 * 校验 DoH 路径（必须为空或以单 `/` 开头）。
 *
 * @param raw - 原始 URL
 * @param problems - 收集器
 */
function inspectDohPath(raw: string, problems: NetworkPolicyProblem[]): void {
  const rest = raw.slice("https://".length);
  const slash = rest.indexOf("/");
  const path = slash === -1 ? "" : rest.slice(slash);
  if (path === "") return;
  if (!path.startsWith("/") || path.startsWith("//")) {
    problems.push({ code: "EC-66", field: "upstreams", reason: "doh_path_not_absolute" });
  }
}

/**
 * 按 scheme 推导传输方式并校验路径安全。
 *
 * @param raw - 原始 URL
 * @param problems - 收集器
 * @returns 传输方式（scheme 不安全时为 null）
 */
function classifyScheme(raw: string, problems: NetworkPolicyProblem[]): DnsMode | null {
  if (raw.startsWith("https://")) {
    inspectDohPath(raw, problems);
    return "doh";
  }
  if (raw.startsWith("tls://")) return "dot";
  problems.push({ code: "EC-66", field: "upstreams", reason: "unsafe_scheme" });
  return null;
}

/**
 * 校验上游 URL：协议限于 `https`/`tls`，禁 userinfo 与明文 53。
 *
 * @param raw - 原始 URL
 * @param declared - 声明协议（缺省按 scheme 推导）
 * @returns 问题列表与推导出的传输方式
 */
function inspectUpstream(
  raw: string,
  declared: DnsMode | undefined,
): { problems: NetworkPolicyProblem[]; protocol: DnsMode } {
  const problems: NetworkPolicyProblem[] = [];
  if (raw.includes("@")) {
    problems.push({ code: "EC-66", field: "upstreams", reason: "url_has_userinfo" });
  }
  if (/:\/\/[^/]*:53(?:[/?#]|$)/.test(raw)) {
    problems.push({ code: "EC-66", field: "upstreams", reason: "plaintext_53" });
  }
  const protocol = classifyScheme(raw, problems) ?? "doh";
  if (declared !== undefined && declared !== protocol) {
    problems.push({ code: "EC-64", field: "upstreams", reason: "protocol_mismatch" });
  }
  return { problems, protocol };
}

/**
 * 取条目 URL（字符串条目或 `{url}` 对象）。
 *
 * @param item - 原始条目
 * @returns URL 或 null
 */
function extractUrl(item: unknown): string | null {
  const url = typeof item === "string" ? item : jsonField(item, "url");
  if (typeof url !== "string" || url.trim() === "") return null;
  return url;
}

/**
 * 取条目来源标记。
 *
 * @param item - 原始条目
 * @returns `preset` / `custom`
 */
function extractSource(item: unknown): "preset" | "custom" {
  const record = typeof item === "object" && item !== null ? asRecord(item) : null;
  return record?.source === "preset" ? "preset" : "custom";
}

/**
 * 取条目声明的传输方式。
 *
 * @param item - 原始条目
 * @returns 声明的协议或 undefined
 */
function extractProtocol(item: unknown): DnsMode | undefined {
  const record = typeof item === "object" && item !== null ? asRecord(item) : null;
  const declared = record?.protocol;
  return declared === "doh" || declared === "dot" ? declared : undefined;
}

/**
 * 归一单条上游（字符串或 `{url,protocol,source}`）。
 *
 * @param item - 原始条目
 * @param mode - 解析方式
 * @param problems - 收集器
 * @returns 归一后的条目（非法时 null）
 */
function normalizeUpstreamItem(
  item: unknown,
  mode: ResolutionMode,
  problems: NetworkPolicyProblem[],
): UpstreamEntry | null {
  const url = extractUrl(item);
  if (url === null) {
    problems.push({ code: "EC-64", field: "upstreams", reason: "invalid_url" });
    return null;
  }
  const source = extractSource(item);
  // `system` 下上游只占位不生效：原样保存、不做语义校验（API-49 验收 03）
  if (mode === "system") return { url, protocol: "doh", source };

  const inspected = inspectUpstream(url, extractProtocol(item));
  problems.push(...inspected.problems);
  return { url, protocol: inspected.protocol, source };
}

/**
 * 校验上游条数（仅 `encrypted` 生效）。
 *
 * @param count - 归一后的条数
 * @param mode - 解析方式
 * @param problems - 收集器
 */
function assertUpstreamCount(
  count: number,
  mode: ResolutionMode,
  problems: NetworkPolicyProblem[],
): void {
  const { min, max } = NETWORK_POLICY_LIMITS.upstreams;
  if (mode === "encrypted" && (count < min || count > max)) {
    problems.push({ code: "EC-64", field: "upstreams", reason: "count_out_of_range" });
  }
}

/** 判定是否为合法上游模式（运行期收窄） */
function isUpstreamMode(value: unknown): value is UpstreamMode {
  return value === "load_balance" || value === "parallel" || value === "fastest_addr";
}

/**
 * 校验 `upstreamMode`。
 *
 * @param value - 原始值
 * @returns 问题列表（缺省合法）
 */
function validateUpstreamMode(value: unknown): NetworkPolicyProblem[] {
  if (value === undefined || isUpstreamMode(value)) return [];
  return [{ code: "EC-64", field: "upstreamMode", reason: "enum_invalid" }];
}

/**
 * 校验 IP 字面量数组。
 *
 * @param value - 原始值
 * @param max - 上限
 * @param field - 字段名
 * @param problems - 收集器
 * @returns 归一后的数组
 */
export function validateIpList(
  value: unknown,
  max: number,
  field: string,
  problems: NetworkPolicyProblem[],
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push({ code: "EC-64", field, reason: "type_invalid" });
    return [];
  }
  if (value.length > max) {
    problems.push({ code: "EC-64", field, reason: "count_out_of_range" });
  }
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || (!isIpv4(item) && !isIpv6(item))) {
      problems.push({ code: "EC-64", field, reason: "ip_literal_required" });
      continue;
    }
    items.push(item);
  }
  return items;
}

/**
 * 校验回落上游：0~10 条，仅 `https://`/`tls://`。
 *
 * @param value - 原始值
 * @param problems - 收集器
 * @returns 归一后的数组
 */
function validateFallbacks(value: unknown, problems: NetworkPolicyProblem[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push({ code: "EC-64", field: "fallbackUpstreams", reason: "type_invalid" });
    return [];
  }
  if (value.length > NETWORK_POLICY_LIMITS.fallbackUpstreams.max) {
    problems.push({ code: "EC-64", field: "fallbackUpstreams", reason: "count_out_of_range" });
  }
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || (!item.startsWith("https://") && !item.startsWith("tls://"))) {
      problems.push({ code: "EC-64", field: "fallbackUpstreams", reason: "unsafe_scheme" });
      continue;
    }
    items.push(item);
  }
  return items;
}

/**
 * 校验上游相关字段（`upstreams` / `upstreamMode` / `bootstrapDns` / `fallbackUpstreams`）。
 *
 * @param raw - 原始入参
 * @param mode - 解析方式
 * @returns 问题列表与归一后的值
 */
export function validateUpstreams(
  raw: Record<string, unknown>,
  mode: ResolutionMode,
): {
  problems: NetworkPolicyProblem[];
  upstreams: UpstreamEntry[];
  upstreamMode: UpstreamMode;
  bootstrapDns: string[];
  fallbackUpstreams: string[];
} {
  const problems: NetworkPolicyProblem[] = [];
  const rawUpstreams = Array.isArray(raw.upstreams) ? raw.upstreams : [];
  const upstreams: UpstreamEntry[] = [];
  for (const item of rawUpstreams) {
    const normalized = normalizeUpstreamItem(item, mode, problems);
    if (normalized !== null) upstreams.push(normalized);
  }
  assertUpstreamCount(upstreams.length, mode, problems);

  const modeProblems = validateUpstreamMode(raw.upstreamMode);
  problems.push(...modeProblems);

  // `system` 下这些字段只占位不生效：原样保存、不做语义校验（API-49 验收 03）
  const bootstrapDns =
    mode === "system"
      ? toStringList(raw.bootstrapDns)
      : validateIpList(
          raw.bootstrapDns,
          NETWORK_POLICY_LIMITS.bootstrapDns.max,
          "bootstrapDns",
          problems,
        );
  const fallbackUpstreams =
    mode === "system"
      ? toStringList(raw.fallbackUpstreams)
      : validateFallbacks(raw.fallbackUpstreams, problems);

  const upstreamMode: UpstreamMode =
    modeProblems.length === 0 && isUpstreamMode(raw.upstreamMode)
      ? raw.upstreamMode
      : "load_balance";

  return {
    problems,
    upstreams,
    upstreamMode,
    bootstrapDns,
    fallbackUpstreams,
  };
}
