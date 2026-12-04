/**
 * 策略快照（APP API-68）契约件：分段选择、弱 ETag、条件请求比较。
 *
 * 语义（`api_req/03_防护方案与策略对象.md:741-791`）：
 * - 响应只含策略对象（网络策略、高级设置、源订阅引用），**不含规则正文与任何签名材料**；
 * - `ETag` 为弱校验器，必须对**稳定投影**取哈希——`generatedAt` 每次请求都变，不能进哈希，
 *   否则 304 永不可达；
 * - `304` 不改 `policyRevision`、不产生新版本（AP-16）；
 * - `selection[].path` 必须是站内相对路径（禁绝对 URL 与 `..`）。
 */
import { createHash } from "node:crypto";

import type { NetworkPolicyConfig } from "@/data/network-policy";

/** `include` 允许值（`both` = 三段全含） */
export const SNAPSHOT_INCLUDES = ["policy", "advanced", "selection", "both"] as const;

/** `include` 类型 */
export type SnapshotInclude = (typeof SNAPSHOT_INCLUDES)[number];

/** 可分段返回的三段 */
export const SNAPSHOT_SECTIONS = ["policy", "advanced", "selection"] as const;

/** 分段类型 */
export type SnapshotSection = (typeof SNAPSHOT_SECTIONS)[number];

/** 端上最低版本（低于则仅提示升级，本接口不返回 426） */
export const MIN_APP_VERSION = process.env.MIN_APP_VERSION ?? "2.0.0";

/** 归入 `advancedSettings` 的字段（缓存与阻断细节，与 DNS 解析无关） */
export const ADVANCED_SETTING_KEYS = [
  "cacheEnabled",
  "cacheSizeMb",
  "cacheMinTtl",
  "cacheMaxTtl",
  "cacheOptimistic",
  "blockAaaa",
  "blockedTtlSeconds",
] as const;

/** 高级设置形状 */
export type AdvancedSettings = Pick<NetworkPolicyConfig, (typeof ADVANCED_SETTING_KEYS)[number]>;

/** DNS 解析相关字段（`networkPolicy`） */
export type ResolverSettings = Omit<NetworkPolicyConfig, (typeof ADVANCED_SETTING_KEYS)[number]>;

/** 源订阅引用（`selection[]` 元素） */
export interface SelectionRef {
  /** 源标识 */
  sourceId: string;
  /** 档位 */
  tier: string;
  /** 站内相对路径 */
  path: string;
  /** 摘要 */
  sha256: string;
  /** 字节数 */
  bytes: number;
  /** 规则条数 */
  ruleCount: number;
}

/**
 * 拆分网络策略为「解析器设置」与「高级设置」。
 *
 * @param config - 网络策略配置
 * @returns 两段
 */
export function splitNetworkPolicy(config: NetworkPolicyConfig): {
  networkPolicy: ResolverSettings;
  advancedSettings: AdvancedSettings;
} {
  const {
    cacheEnabled,
    cacheSizeMb,
    cacheMinTtl,
    cacheMaxTtl,
    cacheOptimistic,
    blockAaaa,
    blockedTtlSeconds,
    ...resolver
  } = config;
  return {
    networkPolicy: resolver,
    advancedSettings: {
      cacheEnabled,
      cacheSizeMb,
      cacheMinTtl,
      cacheMaxTtl,
      cacheOptimistic,
      blockAaaa,
      blockedTtlSeconds,
    },
  };
}

/**
 * 展开 `include` 为实际返回的分段。
 *
 * @param include - 已校验的枚举
 * @returns 分段列表
 */
export function sectionsForInclude(include: SnapshotInclude): SnapshotSection[] {
  if (include === "both") return [...SNAPSHOT_SECTIONS];
  return [include];
}

/**
 * 校验 `selection[].path`（站内相对路径，禁协议与上跳）。
 *
 * @param path - 待校验路径
 * @returns 是否安全
 */
export function isSafeSelectionPath(path: string): boolean {
  if (path.trim() === "" || path.startsWith("/")) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return false;
  return !path.split("/").includes("..");
}

/**
 * 构造参与 `ETag` 计算的稳定投影（不含 `generatedAt`）。
 *
 * @param input - 版本与分段内容
 * @returns 规范 JSON 字符串
 */
export function buildSnapshotStable(input: {
  policyRevision: number;
  entriesRevision: number;
  mergeSpecVersion: string;
  minAppVersion: string;
  selection: SelectionRef[];
  networkPolicy: ResolverSettings | null;
  advancedSettings: AdvancedSettings | null;
}): string {
  return JSON.stringify({
    policyRevision: input.policyRevision,
    entriesRevision: input.entriesRevision,
    mergeSpecVersion: input.mergeSpecVersion,
    minAppVersion: input.minAppVersion,
    selection: input.selection,
    networkPolicy: input.networkPolicy,
    advancedSettings: input.advancedSettings,
  });
}

/**
 * 由稳定投影生成弱 `ETag`。
 *
 * @param stable - 稳定投影 JSON
 * @returns `W/"<32 hex>"`
 */
export function buildEtag(stable: string): string {
  const digest = createHash("sha256").update(stable, "utf8").digest("hex");
  return `W/"${digest.slice(0, 32)}"`;
}

/**
 * 弱比较 `If-None-Match`（支持 `*`、多值与 `W/` 前缀）。
 *
 * @param header - 请求头原文
 * @param etag - 服务端当前 `ETag`
 * @returns 是否命中
 */
export function matchesIfNoneMatch(header: string | null | undefined, etag: string): boolean {
  if (header === null || header === undefined) return false;
  const raw = header.trim();
  if (raw === "") return false;
  if (raw === "*") return true;
  const target = etag.replace(/^W\//, "").replace(/"/g, "");
  return raw
    .split(",")
    .map((item) => item.trim().replace(/^W\//, "").replace(/"/g, ""))
    .some((item) => item === target);
}
