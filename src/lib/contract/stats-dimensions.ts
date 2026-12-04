/**
 * 统计维度码真源（APP 附录 A `StatsDimensionV2`，d01~d11 只增不改）。
 *
 * @remarks 来源：`D:/GitHub/moatbitx-app/docs/版本管理/v2.0/api_req/04_统计与隐私.md:57-77`
 * 与 `08_接口_契约_错误码.md:1166-1180`。上传侧（API-72）不接收维度码，查询侧（API-73）
 * 用本表把码映射到上行字段；`containsDomain` 决定账号级 k≥3 门槛与防护方案级抑制，
 * `requiresKAnonymity` 记录契约的账号级门槛（d07/d08/d09/d11 无门槛）。
 */

/** 维度码（d01~d11） */
export type StatsDimensionCode =
  | "d01"
  | "d02"
  | "d03"
  | "d04"
  | "d05"
  | "d06"
  | "d07"
  | "d08"
  | "d09"
  | "d10"
  | "d11";

/** 维度定义 */
export interface StatsDimensionDef {
  /** 维度码 */
  code: StatsDimensionCode;
  /** 中文名（文档/日志用，不出口） */
  label: string;
  /** 含域名或 IP 明细 */
  containsDomain: boolean;
  /** 账号级需要 ≥3 台已同意设备 */
  requiresKAnonymity: boolean;
  /** v2.0 是否可用（`false` → `suppressedReason=not_instrumented`） */
  available: boolean;
}

/** 缺省维度码 */
export const DEFAULT_STATS_DIMENSION: StatsDimensionCode = "d01";

/** 维度码表 */
export const STATS_DIMENSIONS: Readonly<Record<StatsDimensionCode, StatsDimensionDef>> = {
  d01: {
    code: "d01",
    label: "根域名",
    containsDomain: true,
    requiresKAnonymity: true,
    available: true,
  },
  d02: {
    code: "d02",
    label: "解析域名",
    containsDomain: true,
    requiresKAnonymity: true,
    available: true,
  },
  d03: {
    code: "d03",
    label: "拦截域名",
    containsDomain: true,
    requiresKAnonymity: true,
    available: true,
  },
  d04: {
    code: "d04",
    label: "拦截原因",
    containsDomain: false,
    requiresKAnonymity: false,
    available: true,
  },
  d05: {
    code: "d05",
    label: "目的国家",
    containsDomain: false,
    requiresKAnonymity: false,
    available: true,
  },
  d06: {
    code: "d06",
    label: "大型平台归类",
    containsDomain: false,
    requiresKAnonymity: false,
    available: false,
  },
  d07: {
    code: "d07",
    label: "查询类型",
    containsDomain: false,
    requiresKAnonymity: false,
    available: true,
  },
  d08: {
    code: "d08",
    label: "结果类型",
    containsDomain: false,
    requiresKAnonymity: false,
    available: true,
  },
  d09: {
    code: "d09",
    label: "协议占比",
    containsDomain: false,
    requiresKAnonymity: false,
    available: true,
  },
  d10: {
    code: "d10",
    label: "来源类别",
    containsDomain: false,
    requiresKAnonymity: false,
    available: false,
  },
  d11: {
    code: "d11",
    label: "时段分布",
    containsDomain: false,
    requiresKAnonymity: false,
    available: true,
  },
};

/** 全部维度码（有序） */
export const STATS_DIMENSION_CODES = Object.keys(STATS_DIMENSIONS).filter(isStatsDimensionCode);

/** 域名类维度（k≥3 与防护方案级抑制的判定集合） */
export const DOMAIN_DIMENSIONS: readonly StatsDimensionCode[] = ["d01", "d02", "d03"];

/**
 * 判断字符串是否为已知维度码。
 *
 * @param value - 待判定值
 * @returns 是否为 `d01~d11`
 */
export function isStatsDimensionCode(value: string): value is StatsDimensionCode {
  return Object.hasOwn(STATS_DIMENSIONS, value);
}

/**
 * 该维度是否含域名/IP 明细（决定账号级门槛与防护方案抑制）。
 *
 * @param code - 维度码
 * @returns 是否含域名
 */
export function dimensionContainsDomain(code: StatsDimensionCode): boolean {
  return STATS_DIMENSIONS[code].containsDomain;
}
