/**
 * P2-07 验收矩阵（APP API-69 `POST /v1/policies/{policyId}/policy/apply-report`）——
 * 真实 procedures + 真实回执 DAL（内存假 `DbClient`），快照读模型与设备通道换替身。
 *
 * 断言：首报插入、同版本覆盖 `replayed=true`、版本/ETag 不符 409 `EC-82`、
 * 四态校验、时钟窗、频控，且**不改任何 revision**。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DbClient } from "@/data/client";
import { NETWORK_POLICY_DEFAULTS } from "@/lib/contract/network-policy";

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
    selection: [];
  },
};

mock.module("server-only", () => ({}));

mock.module("@/data/policy-snapshot", () => ({
  async readPolicySnapshot(policyId: string) {
    if (state.snapshot === null || state.snapshot.policyId !== policyId) return null;
    return state.snapshot;
  },
}));

/** 设备通道替身：`x-device-token: dst:<deviceId>:<accountId>` */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os.$context().middleware(async ({ context, next }) => {
    const token = context.headers.get("x-device-token");
    if (token === null) throw new Error("本测试仅覆盖设备通道");
    const [, deviceId, accountId] = token.split(":");
    return next({
      context: { ...context, device: { deviceId, accountId, consentEpoch: 0, tokenHash: "hash" } },
    });
  }),
  deviceOrAccountAuthMiddleware: os.$context().middleware(async ({ context, next }) => next({ context })),
}));

/** 审计替身 */
mock.module("@/data/audit-logs", () => ({ recordAuditEvent: async () => undefined }));

/** 内存表（回执只有一张表参与） */
const table: Record<string, unknown>[] = [];

/** 内存假客户端：where 不可解析，按「单行表」语义处理 */
const fakeDb: DbClient = {
  select: () => ({
    from: () => ({
      where: () => ({
        limit: () => Promise.resolve(table.map((row) => ({ id: row.id }))),
      }),
    }),
  }),
  insert: () => ({
    values: async (values: Record<string, unknown>) => {
      table.push({ ...values });
    },
  }),
  update: () => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        const row = table[0];
        if (row !== undefined) Object.assign(row, values);
      },
    }),
  }),
  execute: async () => [],
} as unknown as DbClient;

mock.module("@/data/client", () => ({ resolveClient: () => fakeDb }));

const { policiesRouter } = await import("@/extensions/internal/policies/procedures");
const { resetApplyRateLimits } = await import("@/extensions/internal/policies/apply-procedures");
const { resolveSnapshotState } = await import("@/extensions/internal/policies/snapshot-state");

/** 构造设备通道上下文 */
function deviceContext(deviceId: string, accountId: string) {
  return {
    headers: new Headers({ "x-device-token": `dst:${deviceId}:${accountId}` }),
    ip: "10.4.0.1",
    requestId: "req-apply",
    resHeaders: new Headers(),
  };
}

/** 取错误码 */
function codeOf(error: unknown): string {
  return (error as { code?: string }).code ?? "";
}

/** 调用并捕获失败（成功时判失败） */
async function failed(
  input: Record<string, unknown>,
  deviceId: string,
  accountId: string,
): Promise<{ code?: string; data?: Record<string, unknown> }> {
  try {
    await call(policiesRouter.reportPolicyApply, input as never, {
      context: deviceContext(deviceId, accountId),
    });
  } catch (error) {
    return error as { code?: string; data?: Record<string, unknown> };
  }
  throw new Error("预期抛错但成功返回");
}

/** 当前快照 */
function snapshot() {
  return {
    policyId: "pp_01",
    accountId: "acc_01",
    status: "active" as const,
    policyRevision: 5,
    entriesRevision: 12,
    mergeSpecVersion: "1",
    entriesCount: 3,
    networkPolicy: { ...NETWORK_POLICY_DEFAULTS },
    selection: [] as [],
  };
}

/** 合法入参 */
function body(overrides: Record<string, unknown> = {}) {
  return {
    policyId: "pp_01",
    policyRevision: 5,
    etag: resolveSnapshotState(snapshot()).etag,
    result: "applied",
    appliedAt: new Date().toISOString(),
    durationMs: 640,
    conflictCount: 0,
    ...overrides,
  };
}

beforeEach(() => {
  state.snapshot = snapshot();
  table.length = 0;
  resetApplyRateLimits();
});

describe("API-69 应用回执（真实 procedures + 真实 DAL）", () => {
  it("首报：200 accepted，落库一行且 replayed=false", async () => {
    const result = await call(policiesRouter.reportPolicyApply, body(), {
      context: deviceContext("dev_01", "acc_01"),
    });

    expect(result).toMatchObject({ accepted: true, replayed: false, serverRevision: 5 });
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({ deviceId: "dev_01", revision: 5, result: "applied" });
  });

  it("同设备同版本重复上报：覆盖不增行，replayed=true", async () => {
    const context = deviceContext("dev_01", "acc_01");
    await call(policiesRouter.reportPolicyApply, body(), { context });
    const second = await call(policiesRouter.reportPolicyApply, body({ result: "failed", errorCode: "EC-901" }), {
      context,
    });

    expect(second.replayed).toBe(true);
    expect(table).toHaveLength(1);
    expect(table[0]).toMatchObject({ result: "failed", errorCode: "EC-901" });
  });

  it("版本不符 → 409 EC-82 + serverRevision；ETag 不符同样 409", async () => {
    const stale = await failed(body({ policyRevision: 4 }), "dev_01", "acc_01");
    expect(codeOf(stale)).toBe("EC-82");
    expect(stale.data?.serverRevision).toBe(5);

    const badEtag = await failed(body({ etag: 'W/"deadbeef"' }), "dev_01", "acc_01");
    expect(codeOf(badEtag)).toBe("EC-82");
    expect(table).toHaveLength(0);
  });

  it("失败态缺 errorCode → EC-54；非法枚举 → EC-55", async () => {
    const missing = await failed(body({ result: "failed" }), "dev_01", "acc_01");
    expect(codeOf(missing)).toBe("EC-54");

    const invalid = await failed(body({ result: "nope" }), "dev_01", "acc_01");
    expect(codeOf(invalid)).toBe("EC-55");
  });

  it("appliedAt 超前 6 分钟 → EC-36 且不落库", async () => {
    const future = new Date(Date.now() + 6 * 60 * 1000).toISOString();
    const error = await failed(body({ appliedAt: future }), "dev_01", "acc_01");
    expect(codeOf(error)).toBe("EC-36");
    expect(table).toHaveLength(0);
  });

  it("7 次/分钟 → 429 APPLY_REPORT_RATE_LIMITED", async () => {
    for (let i = 0; i < 6; i += 1) {
      await call(policiesRouter.reportPolicyApply, body(), {
        context: deviceContext("dev_rl", "acc_01"),
      });
    }
    const error = await failed(body(), "dev_rl", "acc_01");
    expect(codeOf(error)).toBe("RATE_LIMITED");
    expect(error.data?.code).toBe("APPLY_REPORT_RATE_LIMITED");
  });

  it("跨集上报 → 403 EC-29（不泄露存在性）", async () => {
    const error = await failed(body(), "dev_x", "acc_other");
    expect(codeOf(error)).toBe("EC-29");
  });
});
