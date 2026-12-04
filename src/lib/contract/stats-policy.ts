/**
 * 统计上行边界常量（APP API-71/72 的唯一真源，端上不得硬编码）。
 *
 * 依据：APP `04_统计与隐私.md` §2.7（白名单 13 项 / 禁止字段 14 项 / 保留四档 /
 * 匿名门槛 3 / `uploadLimits` 五项）、§3.5（校验 V-72-01~V-72-25）、§3.6（维度五段）。
 *
 * 纪律：
 * - 集合为**封闭**集合，字段名逐字相等；多一个字段即整批拒发（V-72-18）；
 * - `qtypeMix`/`rcodeMix` **不是**顶层字段，只能出现在 `dimensions` 下；
 * - 维度码为封闭集合，未知码 422 `EC-68`（V-72-13）。
 */

/** 允许上行的 13 个顶层字段（顺序即文档顺序，端上按此组装） */
export const ALLOWED_AGGREGATE_FIELDS = [
  "periodStart",
  "periodEnd",
  "bucketMinutes",
  "tzOffsetMinutes",
  "totalQueries",
  "p50Hist",
  "topDomains",
  "topIps",
  "truncatedDomains",
  "truncatedIps",
  "dimensions",
  "protocolShare",
  "k",
] as const;

/** 禁止上行的 14 个字段（命中即整包 422 `EC-68`） */
export const FORBIDDEN_FIELDS = [
  "qname",
  "rawLog",
  "timestampSequence",
  "packageName",
  "uid",
  "clientAddress",
  "deviceName",
  "email",
  "accountId",
  "nickname",
  "ruleId",
  "pattern",
  "latitude",
  "longitude",
] as const;

/** 本机原始日志保留档（四档，缺一即契约违规） */
export const RETENTION_OPTIONS = ["d1", "d7", "d14", "d30"] as const;

/** 默认保留档（恒 `d7`） */
export const DEFAULT_RETENTION = "d7";

/** 跨设备域名/IP 明细的匿名门槛（恒 3） */
export const DOMAIN_K_ANONYMITY = 3;

/** 云端聚合保留天数（恒 30；与端上原始日志保留档无关） */
export const STATS_RETENTION_DAYS = 30;

/** 端上桶宽（分钟，恒 5） */
export const BUCKET_MINUTES = 5;

/** 直方图槽数（周期等分 24 槽） */
export const HIST_SLOTS = 24;

/** 上传上限（端上不得硬编码，经 API-71 下发） */
export const STATS_UPLOAD_LIMITS = {
  /** 单请求体积上限（2 MiB） */
  maxBytes: 2 * 1024 * 1024,
  /** 域名 Top 上限 */
  maxDomains: 3000,
  /** IP Top 上限 */
  maxIps: 3000,
  /** 单周期跨度上限（小时） */
  maxPeriodHours: 24,
  /** 桶宽（分钟） */
  bucketMinutes: BUCKET_MINUTES,
} as const;

/** 统计政策版本（API-75 必填字段来源） */
export const STATS_POLICY_VERSION = "pol_2026_11";

/** 同意文本版本（API-75 必填字段来源） */
export const STATS_CONSENT_VERSION = "consent_2026_11";

/** `dimensions` 的五个段名（顺序即文档顺序） */
export const DIMENSION_SECTIONS = [
  "blockReason",
  "destinationCountry",
  "encryptedShare",
  "qtypeMix",
  "rcodeMix",
] as const;

/** 维度段名 */
export type DimensionSection = (typeof DIMENSION_SECTIONS)[number];

/**
 * 各段的封闭维度码集合。
 *
 * `destinationCountry` 为 ISO alpha-2（动态集合，用正则校验）；
 * `not_instrumented` 的段必须**整段缺省**，不以 0 填充。
 */
export const DIMENSION_CODES: Record<
  Exclude<DimensionSection, "destinationCountry">,
  readonly string[]
> = {
  blockReason: ["none", "entry", "source", "policy", "other"],
  encryptedShare: ["system", "encrypted"],
  qtypeMix: ["A", "AAAA", "HTTPS", "TXT", "other"],
  rcodeMix: ["NOERROR", "NXDOMAIN", "SERVFAIL", "BLOCKED", "OTHER"],
};

/** ISO 3166-1 alpha-2 国家码形态 */
export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

/**
 * 判定维度码是否合法。
 *
 * @param section - 维度段名
 * @param code - 维度码
 * @returns 合法为 `true`
 */
export function isKnownDimensionCode(section: DimensionSection, code: string): boolean {
  if (section === "destinationCountry") return COUNTRY_CODE_PATTERN.test(code);
  return DIMENSION_CODES[section].includes(code);
}
