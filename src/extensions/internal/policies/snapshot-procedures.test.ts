/**
 * 策略快照过程单测（P2-05 / APP API-68）：归属、条件请求、分段与读频控。
 *
 * 设备通道中间件与读模型全部替身；频控走真实滑窗（`@/lib/contract/rate-limit`），
 * 保证 429 与 `SNAPSHOT_READ_RATE_LIMITED` 子码不被 mock 掏空。
 */
import "@orpc/openapi/extensions/route";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { PolicySnapshotRecord } from "@/data/policy-snapshot";
import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";

/** 读模型替身 */
const state: { snapshot: PolicySnapshotRecord | null } = { snapshot: null };

mock.module("@/data/policy-snapshot", () => ({
  readPolicySnapshot: async () => state.snapshot,
}));

/**
 * 设备通道中间件替身：把测试上下文里的 `device` 透传下去。
 *
 * 真实中间件校验 `dst_` 令牌；本测试只验证处理器语义，令牌面在 E2E 覆盖。
 */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) => next({ context: { ...context, device: context.device } })),
}));

const { snapshotProcedures, resetSnapshotRateLimits } = await import("./snapshot-procedures");

interface DeviceContext {
  device: { deviceId: string; accountId: string } | null;
}

/** 组装请求上下文 */
function makeContext(options: { deviceId?: string; accountId?: string; headers?: Headers } = {}) {
  return {
    headers: options.headers ?? new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_snapshot",
    user: null,
    authType: "device" as const,
    device: {
      deviceId: options.deviceId ?? "dvc_01",
      accountId: options.accountId ?? "acc_01",
    },
    app: null,
  } satisfies DeviceContext & Record<string, unknown>;
}

/** 快照替身 */
function snapshot(overrides: Partial<PolicySnapshotRecord> = {}): PolicySnapshotRecord {
  return {
    policyId: "pp_01",
    accountId: "acc_01",
    status: "active",
    policyRevision: 5,
    entriesRevision: 12,
    mergeSpecVersion: "1",
    entriesCount: 37,
    networkPolicy: { ...NETWORK_POLICY_DEFAULTS },
    selection: [],
    ...overrides,
  };
}

/** 断言错误码并返回错误对象 */
async function expectCode(promise: Promise<unknown>, code: string): Promise<ORPCError<string, object>> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ORPCError);
    const orpc = error as ORPCError<string, object>;
    expect(orpc.code).toBe(code);
    return orpc;
  }
  throw new Error(`期望抛出 ${code}，实际成功`);
}

beforeEach(() => {
  state.snapshot = snapshot();
});

describe("getPolicySnapshot（APP API-68）", () => {
  it("成功：回传版本、计数与默认解析器设置，并写三条响应头", async () => {
    const context = makeContext();
    const result = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context });

    expect(result.policyRevision).toBe(5);
    expect(result.entriesRevision).toBe(12);
    expect(result.entriesCount).toBe(37);
    expect(result.notModified).toBe(false);
    expect(result.networkPolicy).toMatchObject({ resolutionMode: "system", upstreams: [] });
    expect(result.advancedSettings).toMatchObject({ cacheSizeMb: 16 });
    expect(result.selection).toEqual([]);
    expect(context.resHeaders.get("etag")).toBe(result.etag);
    expect(context.resHeaders.get("x-policy-revision")).toBe("5");
    expect(context.resHeaders.get("cache-control")).toBe("private, no-cache");
  });

  it("跨集与不存在同响应（不泄露存在性）", async () => {
    await expectCode(
      call(
        snapshotProcedures.getPolicySnapshot,
        { policyId: "pp_01" },
        { context: makeContext({ accountId: "acc_other" }) },
      ),
      "EC-29",
    );

    state.snapshot = null;
    await expectCode(
      call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext() }),
      "EC-29",
    );
  });

  it("system 模式上游恒空；encrypted 模式原样下发", async () => {
    state.snapshot = snapshot({
      networkPolicy: {
        ...NETWORK_POLICY_DEFAULTS,
        resolutionMode: "encrypted",
        dnsMode: "doh",
        upstreams: [{ url: "https://dns.example/dns-query", protocol: "doh", source: "manual" }],
      },
    });

    const result = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext() });
    expect(result.networkPolicy?.resolutionMode).toBe("encrypted");
    expect(result.networkPolicy?.upstreams).toHaveLength(1);
  });

  it("include 收窄分段：只回请求的那一段", async () => {
    const context = makeContext();
    const result = await call(
      snapshotProcedures.getPolicySnapshot,
      { policyId: "pp_01", include: "advanced" },
      { context },
    );

    expect(result.networkPolicy).toBeUndefined();
    expect(result.advancedSettings).toBeDefined();
    expect(result.selection).toBeUndefined();
  });

  it("ETag 与 include 无关：同一版本任意分段得到同一 ETag", async () => {
    const bothContext = makeContext();
    const both = await call(
      snapshotProcedures.getPolicySnapshot,
      { policyId: "pp_01", include: "both" },
      { context: bothContext },
    );

    for (const include of ["policy", "advanced", "selection"] as const) {
      const context = makeContext();
      const partial = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01", include }, { context });
      expect(partial.etag).toBe(both.etag);
      expect(context.resHeaders.get("etag")).toBe(both.etag);
    }
  });

  it("If-None-Match 命中：notModified=true 且置 304 标记头", async () => {
    const first = makeContext();
    const initial = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: first });

    const revalidated = makeContext({ headers: new Headers({ "if-none-match": initial.etag }) });
    const result = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: revalidated });

    expect(result.notModified).toBe(true);
    expect(result.etag).toBe(initial.etag);
    expect(result.policyRevision).toBe(initial.policyRevision);
    expect(revalidated.resHeaders.get("x-conditional-not-modified")).toBe("1");
  });

  it("条目写只改 entriesRevision 时 ETag 变化但策略版本不变", async () => {
    const first = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext() });

    state.snapshot = snapshot({ entriesRevision: 13 });
    const second = await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext() });

    expect(second.etag).not.toBe(first.etag);
    expect(second.policyRevision).toBe(first.policyRevision);
    expect(second.entriesRevision).toBe(13);
  });

  it("selection 引用非法路径时 403", async () => {
    state.snapshot = snapshot({
      selection: [
        {
          sourceId: "src_evil",
          tier: "plus",
          path: "https://evil.example/list.txt",
          sha256: "0".repeat(64),
          bytes: 1,
          ruleCount: 1,
        },
      ],
    });

    await expectCode(
      call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext() }),
      "EC-29",
    );
  });

  it("超过 60 次/分钟/设备 → 429 + SNAPSHOT_READ_RATE_LIMITED", async () => {
    const deviceId = "dvc_ratelimit";
    for (let index = 0; index < 60; index += 1) {
      await call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext({ deviceId }) });
    }

    const error = await expectCode(
      call(snapshotProcedures.getPolicySnapshot, { policyId: "pp_01" }, { context: makeContext({ deviceId }) }),
      "RATE_LIMITED",
    );
    expect(error.data).toMatchObject({ code: "SNAPSHOT_READ_RATE_LIMITED" });
  });
});

describe("限流接缝", () => {
  it("resetSnapshotRateLimits 可清空计数（测试间隔离用）", () => {
    expect(() => resetSnapshotRateLimits()).not.toThrow();
  });
});
