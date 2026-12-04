/**
 * 策略应用回执过程单测（P2-07 / APP API-69）。
 *
 * 设备通道中间件、快照读模型、回执 DAL、审计全部替身；`ETag` 走真实
 * `resolveSnapshotState`，保证「版本/ETag 比对」这条主路径不被 mock 掏空。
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

/** DAAL 替身 */
const dal = {
  upsertApplyReport: mock(async () => ({ replayed: false, id: "par_01" })),
};

mock.module("@/data/policy-apply", () => dal);

/** 审计替身 */
const audit = {
  recordAuditEvent: mock(async () => undefined),
};

mock.module("@/data/audit-logs", () => audit);

/** 设备通道中间件替身 */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceAuthMiddleware: os
    .$context()
    .middleware(async ({ context, next }) => next({ context: { ...context, device: context.device } })),
}));

const { applyProcedures, resetApplyRateLimits } = await import("./apply-procedures");
const { resolveSnapshotState } = await import("./snapshot-state");

/** 组装请求上下文 */
function makeContext(options: { deviceId?: string; accountId?: string } = {}) {
  return {
    headers: new Headers(),
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_apply",
    user: null,
    authType: "device" as const,
    device: { deviceId: options.deviceId ?? "dev_01", accountId: options.accountId ?? "acc_01" },
    app: null,
  };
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

/** 与快照匹配的合法入参 */
function body(overrides: Record<string, unknown> = {}) {
  return {
    policyId: "pp_01",
    policyRevision: 5,
    etag: resolveSnapshotState(snapshot()).etag,
    result: "applied",
    appliedAt: new Date().toISOString(),
    durationMs: 900,
    conflictCount: 0,
    ...overrides,
  };
}

/** 取错误码（非 `ORPCError` 直接判失败） */
async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ORPCError);
    return (error as ORPCError<string, unknown>).code;
  }
  throw new Error("预期抛错但成功返回");
}

beforeEach(() => {
  state.snapshot = snapshot();
  dal.upsertApplyReport.mockReset();
  dal.upsertApplyReport.mockImplementation(async () => ({ replayed: false, id: "par_01" }));
  audit.recordAuditEvent.mockReset();
  audit.recordAuditEvent.mockImplementation(async () => undefined);
  resetApplyRateLimits();
});

describe("reportPolicyApply（P2-07 / API-69）", () => {
  it("applied：受理并回 serverRevision 与建议间隔，审计落库", async () => {
    const result = await call(applyProcedures.reportPolicyApply, body(), {
      context: makeContext(),
    });

    expect(result).toEqual({
      accepted: true,
      replayed: false,
      serverRevision: 5,
      nextCheckAfterSeconds: 300,
    });
    expect(dal.upsertApplyReport).toHaveBeenCalledTimes(1);
    expect(dal.upsertApplyReport.mock.calls[0]?.[0]).toMatchObject({
      deviceId: "dev_01",
      policyId: "pp_01",
      accountId: "acc_01",
      revision: 5,
      result: "applied",
      errorCode: null,
    });
    expect(audit.recordAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("重复上报：replayed=true 且不重复计数", async () => {
    dal.upsertApplyReport.mockImplementation(async () => ({ replayed: true, id: "par_01" }));

    const result = await call(applyProcedures.reportPolicyApply, body(), {
      context: makeContext(),
    });

    expect(result.replayed).toBe(true);
    expect(result.accepted).toBe(true);
  });

  it("跨集与不存在同响应（不泄露存在性）", async () => {
    expect(
      await codeOf(
        call(applyProcedures.reportPolicyApply, body(), {
          context: makeContext({ accountId: "acc_other" }),
        }),
      ),
    ).toBe("EC-29");

    state.snapshot = null;
    expect(await codeOf(call(applyProcedures.reportPolicyApply, body(), { context: makeContext() }))).toBe("EC-29");
  });

  it("版本落后或领先 → 409 EC-82 + serverRevision", async () => {
    const attempts = [body({ policyRevision: 4 }), body({ policyRevision: 6 })];
    for (const input of attempts) {
      try {
        await call(applyProcedures.reportPolicyApply, input, { context: makeContext() });
        throw new Error("预期抛错");
      } catch (error) {
        const typed = error as ORPCError<string, { reason?: string; serverRevision?: number }>;
        expect(typed.code).toBe("EC-82");
        expect(typed.data).toEqual({
          reason: "policy_revision_conflict",
          serverRevision: 5,
        });
      }
    }
  });

  it("ETag 与服务端不符 → 409 EC-82（弱校验器前缀容忍）", async () => {
    const strong = resolveSnapshotState(snapshot()).etag.slice(2);
    const accepted = await call(applyProcedures.reportPolicyApply, body({ etag: strong }), { context: makeContext() });
    expect(accepted.serverRevision).toBe(5);

    expect(
      await codeOf(
        call(applyProcedures.reportPolicyApply, body({ etag: 'W/"deadbeef"' }), {
          context: makeContext({ deviceId: "dev_02" }),
        }),
      ),
    ).toBe("EC-82");
  });

  it("result 非法 → 422 EC-55 field=result", async () => {
    try {
      await call(applyProcedures.reportPolicyApply, body({ result: "unknown" }), {
        context: makeContext(),
      });
      throw new Error("预期抛错");
    } catch (error) {
      const typed = error as ORPCError<string, { field?: string }>;
      expect(typed.code).toBe("EC-55");
      expect(typed.data.field).toBe("result");
    }
  });

  it("failed 缺 errorCode → EC-54", async () => {
    expect(
      await codeOf(
        call(applyProcedures.reportPolicyApply, body({ result: "failed" }), {
          context: makeContext(),
        }),
      ),
    ).toBe("EC-54");
  });

  it("appliedAt 超前 6 分钟 → 422 EC-36", async () => {
    const future = new Date(Date.now() + 6 * 60 * 1000).toISOString();
    expect(
      await codeOf(
        call(applyProcedures.reportPolicyApply, body({ appliedAt: future }), {
          context: makeContext(),
        }),
      ),
    ).toBe("EC-36");
  });

  it("durationMs 越界 / conflictCount 负数 → 422 EC-55", async () => {
    for (const [field, patch] of [
      ["durationMs", { durationMs: 120_001 }],
      ["durationMs", { durationMs: -1 }],
      ["conflictCount", { conflictCount: -1 }],
    ] as const) {
      try {
        await call(applyProcedures.reportPolicyApply, body(patch), { context: makeContext() });
        throw new Error("预期抛错");
      } catch (error) {
        const typed = error as ORPCError<string, { field?: string }>;
        expect(typed.code).toBe("EC-55");
        expect(typed.data.field).toBe(field);
      }
    }
  });

  it("超过 6 次/分钟/设备 → 429 + APPLY_REPORT_RATE_LIMITED", async () => {
    for (let i = 0; i < 6; i += 1) {
      await call(applyProcedures.reportPolicyApply, body(), {
        context: makeContext({ deviceId: "dev_rl" }),
      });
    }
    try {
      await call(applyProcedures.reportPolicyApply, body(), {
        context: makeContext({ deviceId: "dev_rl" }),
      });
      throw new Error("预期抛错");
    } catch (error) {
      const typed = error as ORPCError<string, { code?: string }>;
      expect(typed.code).toBe("RATE_LIMITED");
      expect(typed.data.code).toBe("APPLY_REPORT_RATE_LIMITED");
    }
  });

  it("回执落库失败 → 503 EC-901（不复用 EC-84）", async () => {
    dal.upsertApplyReport.mockImplementation(async () => {
      throw new Error("db down");
    });

    expect(await codeOf(call(applyProcedures.reportPolicyApply, body(), { context: makeContext() }))).toBe("EC-901");
    expect(audit.recordAuditEvent).not.toHaveBeenCalled();
  });
});
