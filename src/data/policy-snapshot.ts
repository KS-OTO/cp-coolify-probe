/**
 * 策略快照读模型（P2-05 / APP API-68）。
 *
 * 只读方案版本、条目计数与网络策略配置；**不读规则正文、不组包、不带签名材料**。
 * `selection[]` 依赖源订阅（P2-03，现等 D-10 裁定），当前不会有订阅行，故恒空数组。
 */
import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import type { NetworkPolicyConfig } from "@/data/network-policy";
import { ruleEntries } from "@/db/schema/entries";
import { networkPolicies } from "@/db/schema/network-policies";
import { ruleSets } from "@/db/schema/policies";
import {
  type BlockMode,
  type DnsMode,
  type ResolutionMode,
  type UpstreamMode,
} from "@/lib/contract/network-policy";
import type { SelectionRef } from "@/lib/contract/policy-snapshot";

/** 快照读模型 */
export interface PolicySnapshotRecord {
  /** 方案标识 */
  policyId: string;
  /** 归属账号 */
  accountId: string;
  /** 方案状态 */
  status: "active" | "archived";
  /** 策略版本 */
  policyRevision: number;
  /** 条目引用版本 */
  entriesRevision: number;
  /** 合并规范版本 */
  mergeSpecVersion: string;
  /** 本集活跃条目数 */
  entriesCount: number;
  /** 网络策略配置（无行时为 null，由调用方决定是否回落默认值） */
  networkPolicy: NetworkPolicyConfig | null;
  /** 源订阅引用（P2-03 前恒空） */
  selection: SelectionRef[];
}

/**
 * 读取方案快照。
 *
 * @param policyId - 方案标识
 * @param client - 可选事务客户端
 * @returns 快照或 null（方案不存在）
 */
export async function readPolicySnapshot(
  policyId: string,
  client?: DbClient,
): Promise<PolicySnapshotRecord | null> {
  const db = resolveClient(client);
  const [policyRows, entryTallyRows, networkRows] = await Promise.all([
    db
      .select({
        policyId: ruleSets.policyId,
        accountId: ruleSets.accountId,
        status: ruleSets.status,
        policyRevision: ruleSets.policyRevision,
        entriesRevision: ruleSets.entriesRevision,
        mergeSpecVersion: ruleSets.mergeSpecVersion,
      })
      .from(ruleSets)
      .where(eq(ruleSets.policyId, policyId))
      .limit(1),
    db
      .select({ total: count() })
      .from(ruleEntries)
      .where(and(eq(ruleEntries.policyId, policyId), isNull(ruleEntries.deletedAt))),
    db.select().from(networkPolicies).where(eq(networkPolicies.policyId, policyId)).limit(1),
  ]);
  const [policy] = policyRows;
  if (policy === undefined) return null;
  const [entryTally] = entryTallyRows;
  const [network] = networkRows;

  return {
    policyId: policy.policyId,
    accountId: policy.accountId,
    status: policy.status === "archived" ? "archived" : "active",
    policyRevision: policy.policyRevision,
    entriesRevision: policy.entriesRevision,
    mergeSpecVersion: policy.mergeSpecVersion,
    entriesCount: entryTally?.total ?? 0,
    networkPolicy: network === undefined ? null : toConfig(network),
    selection: [],
  };
}

/**
 * 枚举归一：未知值回落契约默认（旧数据/降级写入防御）。
 *
 * @param value - 库里读到的原始文本
 * @returns 合法 `resolutionMode`
 */
function asResolutionMode(value: string): ResolutionMode {
  return value === "encrypted" ? "encrypted" : "system";
}

/**
 * 枚举归一（`dnsMode` 允许空值）。
 *
 * @param value - 库里读到的原始文本
 * @returns 合法 `dnsMode`
 */
function asDnsMode(value: string | null): DnsMode | null {
  if (value === "doh") return "doh";
  if (value === "dot") return "dot";
  return null;
}

/**
 * 枚举归一（`upstreamMode`）。
 *
 * @param value - 库里读到的原始文本
 * @returns 合法 `upstreamMode`
 */
function asUpstreamMode(value: string): UpstreamMode {
  if (value === "parallel") return "parallel";
  if (value === "fastest_addr") return "fastest_addr";
  return "load_balance";
}

/**
 * 枚举归一（`blockMode`）。
 *
 * @param value - 库里读到的原始文本
 * @returns 合法 `blockMode`
 */
function asBlockMode(value: string): BlockMode {
  if (value === "zero_ip") return "zero_ip";
  if (value === "custom_ip") return "custom_ip";
  return "nxdomain";
}

/**
 * 行转配置（丢弃只读三列；其余列均 `notNull` 带默认值，无需兜底）。
 *
 * @param row - `network_policies` 行
 * @returns 可写配置
 */
function toConfig(row: typeof networkPolicies.$inferSelect): NetworkPolicyConfig {
  return {
    resolutionMode: asResolutionMode(row.resolutionMode),
    dnsMode: asDnsMode(row.dnsMode),
    upstreams: row.upstreams,
    upstreamMode: asUpstreamMode(row.upstreamMode),
    timeoutMs: row.timeoutMs,
    bootstrapDns: row.bootstrapDns,
    fallbackUpstreams: row.fallbackUpstreams,
    cacheEnabled: row.cacheEnabled,
    cacheSizeMb: row.cacheSizeMb,
    cacheOptimistic: row.cacheOptimistic,
    cacheMinTtl: row.cacheMinTtl,
    cacheMaxTtl: row.cacheMaxTtl,
    blockMode: asBlockMode(row.blockMode),
    blockCustomIps: row.blockCustomIps,
    blockedTtlSeconds: row.blockedTtlSeconds,
    blockAaaa: row.blockAaaa,
  };
}
