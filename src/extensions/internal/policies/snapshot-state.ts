import type { PolicySnapshotRecord } from "@/data/policy-snapshot";
/**
 * 策略快照稳定投影（API-68 / API-69 共用）。
 *
 * `ETag` 必须由**完整**策略对象投影生成，与 `include` 分段无关：
 * 否则同一版本在 `include=policy` 与 `include=both` 下会得到不同 `ETag`，
 * 客户端缓存与 API-69 的 `etag` 校验都会失效。
 */
import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";
import {
  MIN_APP_VERSION,
  buildEtag,
  buildSnapshotStable,
  splitNetworkPolicy,
  type AdvancedSettings,
  type ResolverSettings,
} from "@/lib/contract/policy-snapshot";

/** 快照稳定投影状态 */
export interface SnapshotState {
  /** 解析器设置（`system` 模式上游已置空） */
  resolver: ResolverSettings;
  /** 高级设置 */
  advancedSettings: AdvancedSettings;
  /** 弱 `ETag`（对完整对象投影取哈希，与分段无关） */
  etag: string;
}

/**
 * 由读模型生成稳定投影状态。
 *
 * @param snapshot - 策略读模型
 * @returns 解析器设置、高级设置与 `ETag`
 */
export function resolveSnapshotState(snapshot: PolicySnapshotRecord): SnapshotState {
  const { networkPolicy, advancedSettings } = splitNetworkPolicy(
    snapshot.networkPolicy ?? NETWORK_POLICY_DEFAULTS,
  );
  // `system` 模式上游恒空（API-68 响应表）
  const resolver: ResolverSettings =
    networkPolicy.resolutionMode === "system" ? { ...networkPolicy, upstreams: [] } : networkPolicy;

  const stable = buildSnapshotStable({
    policyRevision: snapshot.policyRevision,
    entriesRevision: snapshot.entriesRevision,
    mergeSpecVersion: snapshot.mergeSpecVersion,
    minAppVersion: MIN_APP_VERSION,
    selection: snapshot.selection,
    networkPolicy: resolver,
    advancedSettings,
  });

  return { resolver, advancedSettings, etag: buildEtag(stable) };
}
