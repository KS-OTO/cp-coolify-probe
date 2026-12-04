/**
 * 网络策略（`network_policies`，APP API-49 的服务端状态）。
 *
 * 语义边界（`api_req/03_防护方案与策略对象.md:602-663`）：
 * - 与防护方案 **1:1**，随方案删除级联；旧账号懒创建（首次读写时落默认行）。
 * - `resolutionMode=system` 时上游/引导/回落字段**只占位不生效**，切回加密不清空。
 * - 任何可写字段保存 → `rule_sets.policy_revision` 与 `rule_sets.network_policy_revision` 各 +1；
 *   无实际变化的重复写在事务内判为 no-op，不递增。
 * - 只读字段（`revision`/`updatedAt`/`updatedByDeviceId`/`policyId`）不进本表的主键之外语义，
 *   `revision` 由 `rule_sets.policy_revision` 派生。
 */
import { sql } from "drizzle-orm";

import { boolean, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { ruleSets } from "@/db/schema/policies";
import type { UpstreamEntry } from "@/lib/contract/network-policy";

/** 网络策略（单方案单行） */
export const networkPolicies = pgTable("network_policies", {
  /** 归属方案（`rule_sets.policy_id`，1:1 主键） */
  policyId: text("policy_id")
    .primaryKey()
    .references(() => ruleSets.policyId, { onDelete: "cascade" }),
  /** `system`（本机解析）/ `encrypted`（加密 DNS） */
  resolutionMode: text("resolution_mode").notNull().default("system"),
  /** `doh` / `dot`；仅 `encrypted` 有值 */
  dnsMode: text("dns_mode"),
  /** 上游列表（`{url,protocol,source}`） */
  upstreams: jsonb("upstreams").$type<UpstreamEntry[]>().notNull().default([]),
  /** `load_balance` / `parallel` / `fastest_addr` */
  upstreamMode: text("upstream_mode").notNull().default("load_balance"),
  /** 上游请求超时（1000~10000，步进 500） */
  timeoutMs: integer("timeout_ms").notNull().default(5000),
  /** 引导 DNS（0~3 个 IP 字面量） */
  bootstrapDns: jsonb("bootstrap_dns").$type<string[]>().notNull().default([]),
  /** 加密失败回落上游（0~10 条） */
  fallbackUpstreams: jsonb("fallback_upstreams").$type<string[]>().notNull().default([]),
  /** 缓存开关 */
  cacheEnabled: boolean("cache_enabled").notNull().default(true),
  /** 缓存容量（1~64 MB） */
  cacheSizeMb: integer("cache_size_mb").notNull().default(16),
  /** 乐观缓存 */
  cacheOptimistic: boolean("cache_optimistic").notNull().default(false),
  /** 最小 TTL（0~86400 秒） */
  cacheMinTtl: integer("cache_min_ttl").notNull().default(0),
  /** 最大 TTL（0~86400 秒，≥ 最小 TTL） */
  cacheMaxTtl: integer("cache_max_ttl").notNull().default(86400),
  /** `nxdomain` / `zero_ip` / `custom_ip` */
  blockMode: text("block_mode").notNull().default("nxdomain"),
  /** 自定义拦截地址（1~2 个，IPv4/IPv6 各至多 1） */
  blockCustomIps: jsonb("block_custom_ips").$type<string[]>().notNull().default([]),
  /** 拦截响应 TTL（0~86400 秒） */
  blockedTtlSeconds: integer("blocked_ttl_seconds").notNull().default(0),
  /** 是否拦截 AAAA */
  blockAaaa: boolean("block_aaaa").notNull().default(false),
  /** 最后写入时刻 */
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .default(sql`now()`),
  /** 最后写入设备（账号通道写入为 null） */
  updatedByDeviceId: text("updated_by_device_id"),
});
