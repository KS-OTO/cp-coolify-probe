/**
 * 网络策略 DAL（`network_policies`，P2-04 / APP API-49）。
 *
 * 语义（`api_req/03_防护方案与策略对象.md:602-663`、`02_业务契约约定.md:120`）：
 * - 与方案 1:1，旧账号懒创建：读不到行时返回默认值，不落库；
 * - 写成功 → `rule_sets.policy_revision` 与 `rule_sets.network_policy_revision` 各 +1；
 * - **无实际变化**的重复写判为 no-op，不递增（`02:120`）；
 * - `expectedRevision` 与服务端不等 → `REVISION_CONFLICT`（带 `currentRevision`）。
 *
 * 写操作接受会话事务客户端 `DbClient`，保证幂等键与业务写入同提交。
 */
import "server-only";
import { eq, sql } from "drizzle-orm";

import { resolveClient, type DbClient } from "@/data/client";
import { networkPolicies } from "@/db/schema/network-policies";
import { ruleSets } from "@/db/schema/policies";
import { NETWORK_POLICY_DEFAULTS, type NetworkPolicyDto } from "@/lib/contract/network-policy";

/** 可写部分（去掉只读的版本与写入者字段） */
export type NetworkPolicyConfig = Omit<
  NetworkPolicyDto,
  "revision" | "updatedAt" | "updatedByDeviceId"
>;

/** 网络策略读模型（库内形态） */
export interface NetworkPolicyRow extends NetworkPolicyConfig {
  /** 归属方案 */
  policyId: string;
  /** 最后写入时刻 */
  updatedAt: Date | null;
  /** 最后写入设备 */
  updatedByDeviceId: string | null;
}

/** DAL 错误码 */
export type NetworkPolicyDomainErrorCode = "POLICY_NOT_FOUND" | "ARCHIVED" | "REVISION_CONFLICT";

/** DAL 层业务错误（handler 映射为 `EC-29`/`EC-55`/`EC-82`） */
export class NetworkPolicyDomainError extends Error {
  /** 错误码 */
  readonly code: NetworkPolicyDomainErrorCode;

  /** 服务端当前 `policyRevision`（仅冲突时给出） */
  readonly currentRevision: number | null;

  /**
   * 构造错误。
   *
   * @param code - 错误码
   * @param message - 对外可读消息
   * @param currentRevision - 服务端当前版本（冲突时）
   */
  constructor(
    code: NetworkPolicyDomainErrorCode,
    message: string,
    currentRevision: number | null = null,
  ) {
    super(message);
    this.name = "NetworkPolicyDomainError";
    this.code = code;
    this.currentRevision = currentRevision;
  }
}

/**
 * 读取网络策略行（不存在返回 null，由调用方回落默认值）。
 *
 * @param policyId - 方案标识
 * @param client - 可选事务客户端
 * @returns 行或 null
 */
export async function readNetworkPolicyRow(
  policyId: string,
  client?: DbClient,
): Promise<NetworkPolicyRow | null> {
  const db = resolveClient(client);
  const [row] = await db
    .select()
    .from(networkPolicies)
    .where(eq(networkPolicies.policyId, policyId))
    .limit(1);
  if (row === undefined) return null;
  return {
    policyId: row.policyId,
    resolutionMode: toResolutionMode(row.resolutionMode),
    dnsMode: row.dnsMode === "doh" || row.dnsMode === "dot" ? row.dnsMode : null,
    upstreams: row.upstreams,
    upstreamMode: toUpstreamMode(row.upstreamMode),
    timeoutMs: row.timeoutMs,
    bootstrapDns: row.bootstrapDns,
    fallbackUpstreams: row.fallbackUpstreams,
    cacheEnabled: row.cacheEnabled,
    cacheSizeMb: row.cacheSizeMb,
    cacheOptimistic: row.cacheOptimistic,
    cacheMinTtl: row.cacheMinTtl,
    cacheMaxTtl: row.cacheMaxTtl,
    blockMode: toBlockMode(row.blockMode),
    blockCustomIps: row.blockCustomIps,
    blockedTtlSeconds: row.blockedTtlSeconds,
    blockAaaa: row.blockAaaa,
    updatedAt: row.updatedAt ?? null,
    updatedByDeviceId: row.updatedByDeviceId,
  };
}

/**
 * 归一解析方式（库内未知值按 `system` 处理）。
 *
 * @param value - 库内字符串
 * @returns 解析方式
 */
function toResolutionMode(value: string): "system" | "encrypted" {
  return value === "encrypted" ? "encrypted" : "system";
}

/**
 * 归一上游调度模式。
 *
 * @param value - 库内字符串
 * @returns 调度模式
 */
function toUpstreamMode(value: string): "load_balance" | "parallel" | "fastest_addr" {
  if (value === "parallel" || value === "fastest_addr") return value;
  return "load_balance";
}

/**
 * 归一拦截模式。
 *
 * @param value - 库内字符串
 * @returns 拦截模式
 */
function toBlockMode(value: string): "nxdomain" | "zero_ip" | "custom_ip" {
  if (value === "zero_ip" || value === "custom_ip") return value;
  return "nxdomain";
}

/**
 * 判定配置是否有实际变化（数组按逐项比较）。
 *
 * @param current - 现有配置（无行时为默认值）
 * @param next - 待写入配置
 * @returns 是否变化
 */
export function isNetworkPolicyChanged(
  current: NetworkPolicyConfig,
  next: NetworkPolicyConfig,
): boolean {
  const keys = Object.keys(next).filter((key): key is keyof NetworkPolicyConfig => key in current);
  return keys.some((key) => JSON.stringify(current[key]) !== JSON.stringify(next[key]));
}

/**
 * 写入网络策略（事务内 CAS + 版本递增）。
 *
 * @param options - 写入参数
 * @param options.policyId - 方案标识
 * @param options.config - 归一后的配置
 * @param options.deviceId - 写入设备（账号通道为 null）
 * @param options.expectedRevision - 客户端持有的 `policyRevision`
 * @param options.now - 当前时刻
 * @param options.client - 可选事务客户端
 * @returns 写入后的 DTO、服务端版本与是否真正变更
 */
export async function saveNetworkPolicy(options: {
  policyId: string;
  config: NetworkPolicyConfig;
  deviceId: string | null;
  expectedRevision: number;
  now: Date;
  client?: DbClient;
}): Promise<{ policy: NetworkPolicyDto; revision: number; changed: boolean }> {
  if (options.client !== undefined) return runSave(options.client, options);
  const { db } = await import("@/db");
  return db.transaction((tx) => runSave(tx, options));
}

/**
 * 在给定客户端（事务）上执行 CAS 写入。
 *
 * @param client - 事务客户端
 * @param options - 写入参数
 * @returns 写入结果
 */
async function runSave(
  client: DbClient,
  options: {
    policyId: string;
    config: NetworkPolicyConfig;
    deviceId: string | null;
    expectedRevision: number;
    now: Date;
  },
): Promise<{ policy: NetworkPolicyDto; revision: number; changed: boolean }> {
  const gate = await loadPolicyGate(client, options.policyId);
  assertRevision(gate, options.expectedRevision);

  const existing = await readNetworkPolicyRow(options.policyId, client);
  const current: NetworkPolicyConfig = existing ?? NETWORK_POLICY_DEFAULTS;
  const changed = isNetworkPolicyChanged(current, options.config);

  if (!changed) {
    return {
      changed,
      revision: gate.revision,
      policy: toDto(
        current,
        gate.revision,
        existing?.updatedAt ?? null,
        existing?.updatedByDeviceId ?? null,
      ),
    };
  }

  const bumped = await writeConfig(client, options);
  const revision = bumped ?? gate.revision + 1;
  return {
    changed,
    revision,
    policy: toDto(options.config, revision, options.now, options.deviceId),
  };
}

/** 行锁内读到的方案闸门快照 */
interface PolicyGate {
  revision: number;
  status: string;
}

/**
 * 行锁内读取方案版本与状态。
 *
 * @param client - 事务客户端
 * @param policyId - 方案标识
 * @returns 闸门快照
 */
async function loadPolicyGate(client: DbClient, policyId: string): Promise<PolicyGate> {
  const [row] = await client
    .select({ revision: ruleSets.policyRevision, status: ruleSets.status })
    .from(ruleSets)
    .where(eq(ruleSets.policyId, policyId))
    .limit(1)
    .for("update");
  if (row === undefined) {
    throw new NetworkPolicyDomainError("POLICY_NOT_FOUND", "方案不存在");
  }
  return row;
}

/**
 * 校验归档态与乐观锁版本。
 *
 * @param gate - 闸门快照
 * @param expectedRevision - 客户端持有版本
 */
function assertRevision(gate: PolicyGate, expectedRevision: number): void {
  if (gate.status !== "active") {
    throw new NetworkPolicyDomainError("ARCHIVED", "方案已归档");
  }
  if (gate.revision !== expectedRevision) {
    throw new NetworkPolicyDomainError(
      "REVISION_CONFLICT",
      "方案版本已被更新，请刷新后重试",
      gate.revision,
    );
  }
}

/**
 * 落库配置并递增方案版本。
 *
 * @param client - 事务客户端
 * @param options - 写入参数
 * @returns 递增后的 `policyRevision`（未返回行时为 null）
 */
async function writeConfig(
  client: DbClient,
  options: {
    policyId: string;
    config: NetworkPolicyConfig;
    deviceId: string | null;
    now: Date;
  },
): Promise<number | null> {
  const stamp = { updatedAt: options.now, updatedByDeviceId: options.deviceId };
  await client
    .insert(networkPolicies)
    .values({ ...options.config, policyId: options.policyId, ...stamp })
    .onConflictDoUpdate({ target: networkPolicies.policyId, set: { ...options.config, ...stamp } });

  const [bumped] = await client
    .update(ruleSets)
    .set({
      policyRevision: sql`${ruleSets.policyRevision} + 1`,
      networkPolicyRevision: sql`${ruleSets.networkPolicyRevision} + 1`,
      updatedAt: options.now,
    })
    .where(eq(ruleSets.policyId, options.policyId))
    .returning({ policyRevision: ruleSets.policyRevision });
  return bumped?.policyRevision ?? null;
}

/**
 * 组装对外 DTO。
 *
 * @param config - 配置
 * @param revision - 服务端 `policyRevision`
 * @param updatedAt - 最后写入时刻
 * @param updatedByDeviceId - 最后写入设备
 * @returns DTO
 */
function toDto(
  config: NetworkPolicyConfig,
  revision: number,
  updatedAt: Date | null,
  updatedByDeviceId: string | null,
): NetworkPolicyDto {
  return {
    ...config,
    revision,
    updatedAt: updatedAt?.toISOString() ?? null,
    updatedByDeviceId,
  };
}
