/**
 * 聚合统计的集合族校验（直方图 / 协议占比 / 五段维度 / Top 域名 / Top IP）。
 *
 * 与 `stats-aggregate.ts`（信封）分开：集合族规则多、每个都要独立可测，
 * 拆开后单文件不超 500 行、函数复杂度可控。
 */
import { isIP } from "node:net";

import {
  DIMENSION_SECTIONS,
  HIST_SLOTS,
  isKnownDimensionCode,
  STATS_UPLOAD_LIMITS,
  type DimensionSection,
} from "@/lib/contract/stats-policy";
import {
  fail,
  integerArray,
  integerValue,
  objectValue,
  sum,
  type AggregatePayload,
  type Checked,
  type Dimensions,
  type DomainCount,
  type IpCount,
} from "@/lib/contract/stats-shape";

/**
 * 解析集合部分（直方图 / 协议占比 / 维度 / Top 域名 / Top IP）。
 *
 * @param raw - 请求体
 * @param totalQueries - 周期总数（求和基准）
 * @returns 集合字段或首个违规
 */
export function parseCollections(
  raw: Record<string, unknown>,
  totalQueries: number,
): Checked<
  Pick<AggregatePayload, "p50Hist" | "protocolShare" | "dimensions" | "topDomains" | "topIps">
> {
  const hist = checkHistogram(raw.p50Hist, totalQueries);
  if (!hist.ok) return hist;
  const share = checkProtocolShare(raw.protocolShare);
  if (!share.ok) return share;
  const dimensions = checkDimensions(raw.dimensions, totalQueries);
  if (!dimensions.ok) return dimensions;
  const domains = checkDomainCounts(raw.topDomains);
  if (!domains.ok) return domains;
  const ips = checkIpCounts(raw.topIps);
  if (!ips.ok) return ips;
  return {
    ok: true,
    value: {
      p50Hist: hist.value,
      protocolShare: share.value,
      dimensions: dimensions.value,
      topDomains: domains.value,
      topIps: ips.value,
    },
  };
}

/** 直方图校验：24 槽、非负、求和等于总数 */
function checkHistogram(value: unknown, totalQueries: number): Checked<number[]> {
  const hist = integerArray(value);
  if (hist === null) return fail("EC-68", "p50Hist", "not_integer_array");
  if (hist.length !== HIST_SLOTS) return fail("EC-68", "p50Hist", "slot_count_not_24");
  if (hist.some((slot) => slot < 0)) return fail("EC-68", "p50Hist", "negative_slot");
  if (sum(hist) !== totalQueries) return fail("EC-68", "p50Hist", "sum_mismatch");
  return { ok: true, value: hist };
}

/** 协议占比校验：恰两键、有限数、和 1±0.001 */
function checkProtocolShare(value: unknown): Checked<{ system: number; encrypted: number }> {
  const record = objectValue(value);
  if (record === null) return fail("EC-68", "protocolShare", "not_share_object");
  const system = record.system;
  const encrypted = record.encrypted;
  if (Object.keys(record).length !== 2) return fail("EC-68", "protocolShare", "not_share_object");
  if (typeof system !== "number" || typeof encrypted !== "number") {
    return fail("EC-68", "protocolShare", "not_share_object");
  }
  if (!Number.isFinite(system) || !Number.isFinite(encrypted)) {
    return fail("EC-68", "protocolShare", "not_share_object");
  }
  if (Math.abs(system + encrypted - 1) > 0.001) return fail("EC-68", "protocolShare", "sum_not_1");
  return { ok: true, value: { system, encrypted } };
}

/** 维度五段校验：段集合、码集合、逐段求和、必含 `none` */
function checkDimensions(value: unknown, totalQueries: number): Checked<Dimensions> {
  const sections = checkSectionSet(value);
  if (!sections.ok) return sections;
  const parsed: Dimensions = { blockReason: {}, encryptedShare: {} };
  for (const section of DIMENSION_SECTIONS) {
    const raw = sections.value[section];
    if (raw === undefined) continue;
    const counts = checkSectionCounts(section, raw, totalQueries);
    if (!counts.ok) return counts;
    assignSection(parsed, section, counts.value);
  }
  if (!("none" in parsed.blockReason)) {
    return fail("EC-68", "dimensions.blockReason", "missing_none");
  }
  return { ok: true, value: parsed };
}

/** 段集合校验：对象、无未知段、`blockReason`/`encryptedShare` 必在 */
function checkSectionSet(value: unknown): Checked<Record<string, unknown>> {
  const record = objectValue(value);
  if (record === null) return fail("EC-68", "dimensions", "not_object");
  const allowed = new Set<string>(DIMENSION_SECTIONS);
  const extra = Object.keys(record).find((key) => !allowed.has(key));
  if (extra !== undefined) return fail("EC-77", `dimensions.${extra}`, "unexpected_section");
  const missing = (["blockReason", "encryptedShare"] as const).find((key) => !(key in record));
  if (missing !== undefined) return fail("EC-77", `dimensions.${missing}`, "missing_section");
  return { ok: true, value: record };
}

/** 把一段写入结果对象 */
function assignSection(
  target: Dimensions,
  section: DimensionSection,
  counts: Record<string, number>,
): void {
  if (section === "blockReason") target.blockReason = counts;
  else if (section === "destinationCountry") target.destinationCountry = counts;
  else if (section === "encryptedShare") target.encryptedShare = counts;
  else if (section === "qtypeMix") target.qtypeMix = counts;
  else target.rcodeMix = counts;
}

/** 单段校验：对象、码封闭、计数非负、求和等于总数 */
function checkSectionCounts(
  section: DimensionSection,
  value: unknown,
  totalQueries: number,
): Checked<Record<string, number>> {
  const field = `dimensions.${section}`;
  const record = objectValue(value);
  if (record === null) return fail("EC-68", field, "not_object");
  const counts: Record<string, number> = {};
  for (const [code, raw] of Object.entries(record)) {
    if (!isKnownDimensionCode(section, code)) return fail("EC-68", field, "unknown_code");
    const parsed = integerValue(raw);
    if (parsed === null || parsed < 0) return fail("EC-68", field, "negative_or_not_integer");
    counts[code] = parsed;
  }
  if (sum(Object.values(counts)) !== totalQueries)
    return fail("EC-77", field, "section_sum_mismatch");
  return { ok: true, value: counts };
}

/** Top 域名校验：≤3000、`count≥1`、已规范化 */
function checkDomainCounts(value: unknown): Checked<DomainCount[]> {
  const items = checkCountedItems(
    value,
    "topDomains",
    STATS_UPLOAD_LIMITS.maxDomains,
    "over_max_domains",
  );
  if (!items.ok) return items;
  const result: DomainCount[] = [];
  for (const item of items.value) {
    const domain = item.label;
    if (domain.length === 0 || domain.length > 253)
      return fail("EC-68", "topDomains", "bad_domain");
    if (domain.toLowerCase().replace(/\.$/, "") !== domain) {
      return fail("EC-68", "topDomains", "domain_not_normalized");
    }
    result.push({ domain, count: item.count });
  }
  return { ok: true, value: result };
}

/** Top IP 校验：≤3000、`count≥1`、`isIP` 通过 */
function checkIpCounts(value: unknown): Checked<IpCount[]> {
  const items = checkCountedItems(value, "topIps", STATS_UPLOAD_LIMITS.maxIps, "over_max_ips");
  if (!items.ok) return items;
  const result: IpCount[] = [];
  for (const item of items.value) {
    if (isIP(item.label) === 0) return fail("EC-68", "topIps", "bad_ip");
    result.push({ ip: item.label, count: item.count });
  }
  return { ok: true, value: result };
}

/** 通用 `{label,count}` 数组校验（长度上限、计数≥1） */
function checkCountedItems(
  value: unknown,
  field: string,
  maxItems: number,
  overReason: string,
): Checked<Array<{ label: string; count: number }>> {
  if (!Array.isArray(value)) return fail("EC-68", field, "not_array");
  if (value.length > maxItems) return fail("EC-68", field, overReason);
  const result: Array<{ label: string; count: number }> = [];
  for (const item of value) {
    const parsed = parseCountedItem(item, field);
    if (!parsed.ok) return parsed;
    result.push(parsed.value);
  }
  return { ok: true, value: result };
}

/**
 * 单个计数项校验。
 *
 * @param item - 数组元素
 * @param field - 归属字段（`topDomains` / `topIps`）
 * @returns 归一化计数项或违规
 */
function parseCountedItem(item: unknown, field: string): Checked<{ label: string; count: number }> {
  const record = objectValue(item);
  if (record === null) return fail("EC-68", field, "not_object");
  const isDomain = field === "topDomains";
  const label = record[isDomain ? "domain" : "ip"];
  if (typeof label !== "string") return fail("EC-68", field, isDomain ? "bad_domain" : "bad_ip");
  const count = integerValue(record.count);
  if (count === null || count < 1) return fail("EC-68", field, "count_below_1");
  return { ok: true, value: { label, count } };
}
