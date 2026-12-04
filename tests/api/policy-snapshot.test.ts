/**
 * P2-05 验收矩阵（APP API-68 `GET /v1/policies/{policyId}/policy`）——真实 procedures，
 * 快照读模型换内存替身，设备通道鉴权换头驱动的替身。
 *
 * 断言：响应只带引用不带规则正文、`system` 上游恒空、条件请求不刷新版本、
 * 跨集与不存在同响应、条目版本变化换 `ETag` 但策略版本不变。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";
import { CONDITIONAL_NOT_MODIFIED_HEADER } from "@/lib/http/contract-response";

/** 快照替身状态 */
const state = {
  snapshot: null as null | {
    policyId: string;
    accountId: string;
    status: "active" | "archived";
    policyRevision: number;
    entriesRevision: number;
    mergeSpecVersion: string;
    entriesCount: number;
    networkPolicy: typeof NETWORK_POLICY_DEFAULTS | null;
    selection: {
      sourceId: string;
      tier: "free" | "plus" | "pro";
      path: string;
      sha256: string;
      bytes: number;
      ruleCount: number;
    }[];
  },
};

mock.module("server-only", () => ({}));

mock.module("@/data/policy-snapshot", () => ({
  async readPolicySnapshot(policyId: string) {
    if (state.snapshot === null || state.snapshot.policyId !== policyId) return null;
    return state.snapshot;
  },
}));

/** 设备通道替身：`x-device-token` 直接映射为设备主体 */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os.$context().middleware(async ({ context, next }) => {
    const token = context.headers.get("x-device-token");
    if (token === null) throw new Error("本测试仅覆盖设备通道");
    const [, deviceId, accountId] = token.split(":");
    return next({ context: { ...context, device: { deviceId, accountId, consentEpoch: 0, tokenHash: "hash" } } });
  }),
  deviceOrAccountAuthMiddleware: os.$context().middleware(async ({ context, next }) => next({ context })),
}));

// 替身必须先于被测模块装配
const { policiesRouter } = await import("@/extensions/internal/policies/procedures");
const { resetSnapshotRateLimits } = await import("@/extensions/internal/policies/snapshot-procedures");

/**
 * 构造设备通道上下文。
 *
 * @param deviceId - 设备标识
 * @param accountId - 归属账号
 * @param headers - 附加请求头
 * @returns oRPC 上下文
 */
function deviceContext(deviceId: string, accountId: string, headers: Record<string, string> = {}) {
  return {
    headers: new Headers({ "x-device-token": `dst:${deviceId}:${accountId}`, ...headers }),
    ip: "10.3.0.1",
    requestId: "req-snapshot",
    resHeaders: new Headers(),
  };
}

/**
 * 取错误码。
 *
 * @param error - 抛出的异常
 * @returns 错误码
 */
function codeOf(error: unknown): string {
  return (error as { code?: string }).code ?? "";
}

beforeEach(() => {
  resetSnapshotRateLimits();
  state.snapshot = {
    policyId: "pp_0001",
    accountId: "acc_sub_1",
    status: "active",
    policyRevision: 7,
    entriesRevision: 12,
    mergeSpecVersion: "1",
    entriesCount: 3,
    networkPolicy: { ...NETWORK_POLICY_DEFAULTS, resolutionMode: "system", upstreams: [] },
    selection: [
      {
        sourceId: "src_hagezi",
        tier: "plus",
        path: "sources/src_hagezi.jsonl",
        sha256: "a".repeat(64),
        bytes: 1024,
        ruleCount: 64,
      },
    ],
  };
});

describe("策略快照验收（APP API-68）", () => {
  it("成功：引用式响应、版本头齐备、无规则正文", async () => {
    const result = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001", include: "both" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    );

    expect(result.notModified).toBe(false);
    expect(result.policyRevision).toBe(7);
    expect(result.entriesRevision).toBe(12);
    expect(result.entriesCount).toBe(3);
    expect(result.etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
    expect(result.selection).toHaveLength(1);
    // 不含规则正文/包体/签名材料
    const raw = JSON.stringify(result);
    expect(raw.includes('"pattern"')).toBe(false);
    expect(raw.includes("signature")).toBe(false);
    expect(raw.includes("X-Bundle-Hash")).toBe(false);
  });

  it("system 模式：上游恒空数组", async () => {
    const result = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001", include: "policy" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    );

    expect(result.networkPolicy?.upstreams).toEqual([]);
    expect(result.advancedSettings).toBeUndefined();
    expect(result.selection).toBeUndefined();
  });

  it("include=advanced 只回高级设置", async () => {
    const result = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001", include: "advanced" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    );

    expect(result.advancedSettings?.cacheSizeMb).toBe(NETWORK_POLICY_DEFAULTS.cacheSizeMb);
    expect(result.networkPolicy).toBeUndefined();
  });

  it("If-None-Match 命中：notModified 且版本不变", async () => {
    const first = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001", include: "both" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    );

    const context = deviceContext("dvc_1", "acc_sub_1", { "if-none-match": first.etag });
    const second = await call(policiesRouter.getPolicySnapshot, { policyId: "pp_0001", include: "both" }, { context });

    expect(second.notModified).toBe(true);
    expect(second.etag).toBe(first.etag);
    expect(second.policyRevision).toBe(first.policyRevision);
    expect(context.resHeaders.get(CONDITIONAL_NOT_MODIFIED_HEADER)).toBe("1");
  });

  it("条目版本变化换 ETag，策略版本不变", async () => {
    const first = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001", include: "both" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    );

    if (state.snapshot !== null) state.snapshot.entriesRevision = 13;

    const second = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001", include: "both" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    );

    expect(second.etag).not.toBe(first.etag);
    expect(second.policyRevision).toBe(first.policyRevision);
    expect(second.entriesRevision).toBe(13);
  });

  it("跨集与不存在同响应：403 EC-29", async () => {
    const foreign = deviceContext("dvc_other", "acc_sub_other");
    const crossAccount = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001" },
      { context: foreign },
    ).catch((error: unknown) => error);

    const missing = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_missing" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    ).catch((error: unknown) => error);

    expect(codeOf(crossAccount)).toBe("EC-29");
    expect(codeOf(missing)).toBe("EC-29");
  });

  it("非法 selection 路径 → 403 EC-29", async () => {
    if (state.snapshot !== null) {
      state.snapshot.selection = [
        {
          sourceId: "src_evil",
          tier: "plus",
          path: "https://evil.example/x.jsonl",
          sha256: "b".repeat(64),
          bytes: 1,
          ruleCount: 1,
        },
      ];
    }

    const error = await call(
      policiesRouter.getPolicySnapshot,
      { policyId: "pp_0001" },
      { context: deviceContext("dvc_1", "acc_sub_1") },
    ).catch((caught: unknown) => caught);

    expect(codeOf(error)).toBe("EC-29");
  });
});
