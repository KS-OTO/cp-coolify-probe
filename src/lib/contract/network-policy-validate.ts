/**
 * 网络策略语义校验（P2-04，APP API-49）。
 *
 * 与 `./network-policy` 的分工：类型、枚举、冻结常量与 zod 结构在那边；
 * 本文件负责拦截 / 缓存 / 超时 / 能力位，并汇总上游字段（`./network-policy-upstream`）。
 *
 * 错误口径：`EC-64` 字段非法 / `EC-66` URL 含凭据或协议不安全。
 */
import {
  CAPABILITY_UNION,
  NETWORK_POLICY_DEFAULTS,
  NETWORK_POLICY_LIMITS,
  NETWORK_POLICY_READ_ONLY_FIELDS,
  type BlockMode,
  type DnsMode,
  type NetworkPolicyDto,
  type NetworkPolicyProblem,
  type ResolutionMode,
} from "./network-policy";
import { isIpv4, isIpv6, validateIpList, validateUpstreams } from "./network-policy-upstream";

/**
 * 整数夹取：越界与类型错误都记问题并回落到默认值。
 *
 * @param value - 原始值
 * @param min - 下限
 * @param max - 上限
 * @param fallback - 默认值
 * @param field - 字段名
 * @param problems - 收集器
 * @returns 归一后的整数
 */
function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
  field: string,
  problems: NetworkPolicyProblem[],
): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    problems.push({ code: "EC-64", field, reason: "type_invalid" });
    return fallback;
  }
  if (value < min || value > max) {
    problems.push({ code: "EC-64", field, reason: "out_of_range" });
    return fallback;
  }
  return value;
}

/**
 * 校验 `timeoutMs`（1000~10000，步进 500）。
 *
 * @param value - 原始值
 * @param problems - 收集器
 * @returns 归一后的超时毫秒
 */
function validateTimeout(value: unknown, problems: NetworkPolicyProblem[]): number {
  const { min, max, step } = NETWORK_POLICY_LIMITS.timeoutMs;
  const timeoutMs = clampInt(
    value,
    min,
    max,
    NETWORK_POLICY_DEFAULTS.timeoutMs,
    "timeoutMs",
    problems,
  );
  if (timeoutMs % step !== 0) {
    problems.push({ code: "EC-64", field: "timeoutMs", reason: "step_invalid" });
  }
  return timeoutMs;
}

/**
 * 解析拦截模式。
 *
 * @param value - 原始值
 * @param problems - 收集器
 * @returns 归一后的拦截模式
 */
function resolveBlockMode(value: unknown, problems: NetworkPolicyProblem[]): BlockMode {
  const blockMode: BlockMode = value === "zero_ip" || value === "custom_ip" ? value : "nxdomain";
  if (value !== undefined && value !== blockMode) {
    problems.push({ code: "EC-64", field: "blockMode", reason: "enum_invalid" });
  }
  return blockMode;
}

/**
 * 校验 `custom_ip` 的自定义地址集合（族去重与通配地址拒绝）。
 *
 * @param raw - 原始入参
 * @param problems - 收集器
 * @returns 归一后的地址数组
 */
function validateCustomIps(
  raw: Record<string, unknown>,
  problems: NetworkPolicyProblem[],
): string[] {
  const { min, max } = NETWORK_POLICY_LIMITS.blockCustomIps;
  const ips = validateIpList(raw.blockCustomIps, max, "blockCustomIps", problems);
  if (ips.length < min) {
    problems.push({ code: "EC-64", field: "blockCustomIps", reason: "count_out_of_range" });
  }
  if (ips.filter(isIpv4).length > 1 || ips.filter(isIpv6).length > 1) {
    problems.push({ code: "EC-64", field: "blockCustomIps", reason: "family_duplicate" });
  }
  if (ips.some((ip) => ip === "0.0.0.0" || ip === "::")) {
    problems.push({ code: "EC-64", field: "blockCustomIps", reason: "wildcard_forbidden" });
  }
  return ips;
}

/**
 * 校验拦截相关字段（`blockMode` / `blockCustomIps` / `blockedTtlSeconds` / `blockAaaa`）。
 *
 * @param raw - 原始入参
 * @returns 问题列表与归一后的值
 */
function validateBlocking(raw: Record<string, unknown>): {
  problems: NetworkPolicyProblem[];
  blockMode: BlockMode;
  blockCustomIps: string[];
  blockedTtlSeconds: number;
  blockAaaa: boolean;
} {
  const problems: NetworkPolicyProblem[] = [];
  const blockMode = resolveBlockMode(raw.blockMode, problems);

  let blockCustomIps: string[] = [];
  if (blockMode === "custom_ip") {
    blockCustomIps = validateCustomIps(raw, problems);
  } else if (Array.isArray(raw.blockCustomIps) && raw.blockCustomIps.length > 0) {
    problems.push({ code: "EC-64", field: "blockCustomIps", reason: "not_allowed_for_block_mode" });
  }

  return {
    problems,
    blockMode,
    blockCustomIps,
    blockedTtlSeconds: clampInt(
      raw.blockedTtlSeconds,
      0,
      NETWORK_POLICY_LIMITS.ttlSec.max,
      0,
      "blockedTtlSeconds",
      problems,
    ),
    blockAaaa: raw.blockAaaa === true,
  };
}

/**
 * 校验缓存字段（`cacheEnabled` / `cacheSizeMb` / `cacheOptimistic` / TTL 对）。
 *
 * @param raw - 原始入参
 * @returns 问题列表与归一后的值
 */
function validateCache(raw: Record<string, unknown>): {
  problems: NetworkPolicyProblem[];
  cacheEnabled: boolean;
  cacheSizeMb: number;
  cacheOptimistic: boolean;
  cacheMinTtl: number;
  cacheMaxTtl: number;
} {
  const problems: NetworkPolicyProblem[] = [];
  const { min, max } = NETWORK_POLICY_LIMITS.cacheSizeMb;
  const cacheSizeMb = clampInt(
    raw.cacheSizeMb,
    min,
    max,
    NETWORK_POLICY_DEFAULTS.cacheSizeMb,
    "cacheSizeMb",
    problems,
  );
  const cacheMinTtl = clampInt(
    raw.cacheMinTtl,
    0,
    NETWORK_POLICY_LIMITS.ttlSec.max,
    0,
    "cacheMinTtl",
    problems,
  );
  const cacheMaxTtl = clampInt(
    raw.cacheMaxTtl,
    0,
    NETWORK_POLICY_LIMITS.ttlSec.max,
    NETWORK_POLICY_DEFAULTS.cacheMaxTtl,
    "cacheMaxTtl",
    problems,
  );
  if (cacheMaxTtl < cacheMinTtl) {
    problems.push({ code: "EC-64", field: "cacheMaxTtl", reason: "ttl_range_invalid" });
  }
  return {
    problems,
    cacheEnabled: raw.cacheEnabled !== false,
    cacheSizeMb,
    cacheOptimistic: raw.cacheOptimistic === true,
    cacheMinTtl,
    cacheMaxTtl,
  };
}

/**
 * 校验能力位（`requiredCapabilities` 必须是已知能力键）。
 *
 * @param value - 原始值
 * @returns 问题列表
 */
function validateCapabilities(value: unknown): NetworkPolicyProblem[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    return [{ code: "EC-64", field: "requiredCapabilities", reason: "type_invalid" }];
  }
  const problems: NetworkPolicyProblem[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !(CAPABILITY_UNION as readonly string[]).includes(item)) {
      problems.push({
        code: "EC-64",
        field: "requiredCapabilities",
        reason: "CAPABILITY_UNSUPPORTED",
      });
    }
  }
  return problems;
}

/**
 * 解析解析方式。
 *
 * @param value - 原始值
 * @param problems - 收集器
 * @returns 归一后的解析方式
 */
function parseResolutionMode(value: unknown, problems: NetworkPolicyProblem[]): ResolutionMode {
  const resolutionMode: ResolutionMode = value === "encrypted" ? "encrypted" : "system";
  if (value !== undefined && value !== resolutionMode) {
    problems.push({ code: "EC-64", field: "resolutionMode", reason: "enum_invalid" });
  }
  return resolutionMode;
}

/**
 * 解析传输方式（`system` 下恒 null，`encrypted` 下必填）。
 *
 * @param value - 原始值
 * @param mode - 解析方式
 * @param problems - 收集器
 * @returns 归一后的传输方式
 */
function parseDnsMode(
  value: unknown,
  mode: ResolutionMode,
  problems: NetworkPolicyProblem[],
): DnsMode | null {
  const dnsMode: DnsMode | null = value === "dot" ? "dot" : value === "doh" ? "doh" : null;
  if (value !== undefined && value !== null && dnsMode === null) {
    problems.push({ code: "EC-64", field: "dnsMode", reason: "enum_invalid" });
  }
  if (mode === "encrypted" && dnsMode === null) {
    problems.push({ code: "EC-64", field: "dnsMode", reason: "required" });
  }
  return mode === "encrypted" ? dnsMode : null;
}

/**
 * 校验 PUT 入参并归一为 DTO（不含只读的时间与写入者字段）。
 *
 * @param raw - oRPC 透传的原始入参
 * @returns 问题列表、归一后的 DTO 与出现的只读字段
 */
export function validateNetworkPolicyInput(raw: Record<string, unknown>): {
  problems: NetworkPolicyProblem[];
  policy: Omit<NetworkPolicyDto, "revision" | "updatedAt" | "updatedByDeviceId">;
  readOnlyFields: string[];
} {
  const problems: NetworkPolicyProblem[] = [];
  // `policyId` 是路径参数（oRPC 平铺进 input），不算「请求体里出现只读字段」
  const readOnlyFields = NETWORK_POLICY_READ_ONLY_FIELDS.filter(
    (field) => field !== "policyId" && raw[field] !== undefined,
  );

  const resolutionMode = parseResolutionMode(raw.resolutionMode, problems);
  const dnsMode = parseDnsMode(raw.dnsMode, resolutionMode, problems);
  const upstream = validateUpstreams(raw, resolutionMode);
  const blocking = validateBlocking(raw);
  const cache = validateCache(raw);
  problems.push(
    ...upstream.problems,
    ...blocking.problems,
    ...cache.problems,
    ...validateCapabilities(raw.requiredCapabilities),
  );

  return {
    problems,
    readOnlyFields,
    policy: {
      resolutionMode,
      dnsMode,
      upstreams: upstream.upstreams,
      upstreamMode: upstream.upstreamMode,
      timeoutMs: validateTimeout(raw.timeoutMs, problems),
      bootstrapDns: upstream.bootstrapDns,
      fallbackUpstreams: upstream.fallbackUpstreams,
      cacheEnabled: cache.cacheEnabled,
      cacheSizeMb: cache.cacheSizeMb,
      cacheOptimistic: cache.cacheOptimistic,
      cacheMinTtl: cache.cacheMinTtl,
      cacheMaxTtl: cache.cacheMaxTtl,
      blockMode: blocking.blockMode,
      blockCustomIps: blocking.blockCustomIps,
      blockedTtlSeconds: blocking.blockedTtlSeconds,
      blockAaaa: blocking.blockAaaa,
    },
  };
}
