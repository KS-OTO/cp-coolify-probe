/**
 * 网络策略过程单测（P2-04，APP API-49）——真实 procedures + 真实中间件形态，
 * DAL / 幂等 / 审计 / 设备换内存实现。
 *
 * 断言：双通道读写权限差、只读字段、语义校验、CAS 冲突、幂等重放与审计留痕。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

type PolicyStatus = "active" | "archived";

interface PolicyRow {
  policyId: string;
  accountId: string;
  status: PolicyStatus;
  policyRevision: number;
}

interface StoredPolicy {
  resolutionMode: string;
  timeoutMs: number;
}

const state = {
  policies: [] as PolicyRow[],
  stored: new Map<string, StoredPolicy>(),
  audits: [] as { action: string; targetId: string }[],
  idempotency: new Map<string, { hash: string; body: unknown }>(),
  saves: 0,
  deviceRole: "master" as "master" | "member",
  deviceStatus: "active" as "active" | "suspended",
};

class NetworkPolicyDomainError extends Error {
  public readonly code: "POLICY_NOT_FOUND" | "ARCHIVED" | "REVISION_CONFLICT";
  public readonly currentRevision: number | null;

  constructor(
    code: "POLICY_NOT_FOUND" | "ARCHIVED" | "REVISION_CONFLICT",
    message = code,
    currentRevision: number | null = null,
  ) {
    super(message);
    this.name = "NetworkPolicyDomainError";
    this.code = code;
    this.currentRevision = currentRevision;
  }
}

mock.module("@/data/network-policy", () => ({
  NetworkPolicyDomainError,
  async readNetworkPolicyRow(policyId: string) {
    const stored = state.stored.get(policyId);
    if (stored === undefined) return null;
    return {
      policyId,
      resolutionMode: stored.resolutionMode,
      dnsMode: null,
      upstreams: [],
      upstreamMode: "load_balance",
      timeoutMs: stored.timeoutMs,
      bootstrapDns: [],
      fallbackUpstreams: [],
      cacheEnabled: true,
      cacheSizeMb: 16,
      cacheOptimistic: false,
      cacheMinTtl: 0,
      cacheMaxTtl: 86400,
      blockMode: "nxdomain",
      blockCustomIps: [],
      blockedTtlSeconds: 0,
      blockAaaa: false,
      updatedAt: new Date("2026-11-20T00:00:00.000Z"),
      updatedByDeviceId: null,
    };
  },
  async saveNetworkPolicy(input: {
    policyId: string;
    config: StoredPolicy;
    deviceId: string | null;
    expectedRevision: number;
  }) {
    state.saves += 1;
    const row = state.policies.find((item) => item.policyId === input.policyId);
    if (row === undefined) throw new NetworkPolicyDomainError("POLICY_NOT_FOUND");
    if (row.status !== "active") throw new NetworkPolicyDomainError("ARCHIVED");
    if (row.policyRevision !== input.expectedRevision) {
      throw new NetworkPolicyDomainError("REVISION_CONFLICT", "冲突", row.policyRevision);
    }
    const previous = state.stored.get(input.policyId);
    const changed =
      previous === undefined ||
      previous.resolutionMode !== input.config.resolutionMode ||
      previous.timeoutMs !== input.config.timeoutMs;
    state.stored.set(input.policyId, {
      resolutionMode: input.config.resolutionMode,
      timeoutMs: input.config.timeoutMs,
    });
    if (changed) row.policyRevision += 1;
    return {
      changed,
      revision: row.policyRevision,
      policy: {
        ...input.config,
        revision: row.policyRevision,
        updatedAt: "2026-11-21T00:00:00.000Z",
        updatedByDeviceId: input.deviceId,
      },
    };
  },
}));

mock.module("@/data/policies", () => ({
  async readPolicy(policyId: string) {
    return state.policies.find((item) => item.policyId === policyId) ?? null;
  },
}));

mock.module("@/data/idempotency", () => ({
  IdempotencyDomainError: class extends Error {
    readonly code = "IDEMPOTENCY_CONFLICT";
  },
  async runIdempotent(input: {
    scope: string;
    endpoint: string;
    key: string;
    requestHash: string;
    run: (client: unknown) => Promise<{ code: string; body: unknown }>;
  }) {
    const slot = `${input.scope}|${input.endpoint}|${input.key}`;
    const cached = state.idempotency.get(slot);
    if (cached !== undefined) {
      if (cached.hash !== input.requestHash) {
        const { IdempotencyDomainError } = await import("@/data/idempotency");
        throw new IdempotencyDomainError("同键异体");
      }
      return { code: "OK", body: cached.body, replayed: true };
    }
    const result = await input.run({ tag: "tx" });
    state.idempotency.set(slot, { hash: input.requestHash, body: result.body });
    return { ...result, replayed: false };
  },
}));

mock.module("@/data/audit-logs", () => ({
  async recordAuditEvent(event: { action: string; targetId?: string }) {
    state.audits.push({ action: event.action, targetId: event.targetId ?? "" });
  },
}));

mock.module("@/data/devices", () => ({
  async readDevice(deviceId: string) {
    return {
      deviceId,
      accountId: "u-01",
      name: "pixel",
      status: state.deviceStatus,
      role: state.deviceRole,
    };
  },
}));

/** 双通道替身：`x-device-token` → 设备通道；`Bearer acct_<sub>` → 账号通道 */
mock.module("@/extensions/internal/devices/middleware", () => ({
  deviceOrAccountAuthMiddleware: os.$context<Record<string, unknown>>().middleware(async ({ context, next }) => {
    const headers = (context as { headers: Headers }).headers;
    const deviceToken = headers.get("x-device-token");
    if (deviceToken !== null) {
      return next({
        context: {
          device: {
            deviceId: "dev_1",
            accountId: "u-01",
            consentEpoch: 0,
            tokenHash: "hash",
          },
          app: null,
        },
      });
    }
    const raw = headers.get("authorization") ?? "";
    return next({
      context: {
        device: null,
        app: {
          userId: raw.replace(/^Bearer acct_/, ""),
          deviceId: headers.get("x-test-device-id"),
        },
      },
    });
  }),
}));

const { networkProcedures, resetNetworkRateLimits } = await import("@/extensions/internal/network/procedures");

/** 合法 UUIDv7 */
const KEY = "0192f0c0-0000-7000-8000-0000000000bb";

/** 构造请求上下文 */
function makeContext(options: { sub?: string; key?: string | null; device?: boolean } = {}) {
  const { sub = "u-01", key = KEY, device = false } = options;
  const headers = new Headers({ authorization: `Bearer acct_${sub}` });
  if (device) headers.set("x-device-token", "dst_test");
  if (key !== null) headers.set("idempotency-key", key);
  return {
    headers,
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_test",
    user: null,
    authType: "none",
  };
}

/** 取错误码 */
async function codeOf(run: Promise<unknown>): Promise<string> {
  const error = await run.catch((caught: unknown) => caught);
  return (error as { code?: string }).code ?? "";
}

/** 取错误数据 */
async function dataOf(run: Promise<unknown>): Promise<Record<string, unknown>> {
  const error = await run.catch((caught: unknown) => caught);
  return ((error as { data?: Record<string, unknown> }).data ?? {}) as Record<string, unknown>;
}

beforeEach(() => {
  state.policies = [{ policyId: "pp_1", accountId: "u-01", status: "active", policyRevision: 1 }];
  state.stored.clear();
  state.audits = [];
  state.idempotency.clear();
  state.saves = 0;
  state.deviceRole = "master";
  state.deviceStatus = "active";
  resetNetworkRateLimits();
});

describe("GET /api/v1/policies/{policyId}/network-policy", () => {
  it("无行时回默认策略（system / 5000ms / 16MB）", async () => {
    const result = await call(networkProcedures.getNetworkPolicy, { policyId: "pp_1" }, { context: makeContext() });
    expect(result.source).toBe("cloud");
    expect(result.readOnly).toBe(false);
    expect(result.networkPolicy.resolutionMode).toBe("system");
    expect(result.networkPolicy.timeoutMs).toBe(5000);
    expect(result.networkPolicy.revision).toBe(1);
    expect(result.capabilities.apply).toBe(true);
    expect(result.limits.upstreams).toEqual({ min: 1, max: 10 });
  });

  it("有行时透出配置且 `revision` 取方案版本", async () => {
    state.stored.set("pp_1", { resolutionMode: "encrypted", timeoutMs: 6000 });
    state.policies[0]!.policyRevision = 4;
    const result = await call(networkProcedures.getNetworkPolicy, { policyId: "pp_1" }, { context: makeContext() });
    expect(result.networkPolicy.resolutionMode).toBe("encrypted");
    expect(result.networkPolicy.timeoutMs).toBe(6000);
    expect(result.networkPolicy.revision).toBe(4);
  });

  it("跨账号按不存在处理 → 403 EC-29", async () => {
    const run = call(
      networkProcedures.getNetworkPolicy,
      { policyId: "pp_1" },
      { context: makeContext({ sub: "sub_2" }) },
    );
    expect(await codeOf(run)).toBe("EC-29");
  });

  it("设备通道只读且不可 apply", async () => {
    const result = await call(
      networkProcedures.getNetworkPolicy,
      { policyId: "pp_1" },
      { context: makeContext({ device: true }) },
    );
    expect(result.readOnly).toBe(true);
    expect(result.capabilities.apply).toBe(false);
  });

  it("归档方案对账号通道也是只读", async () => {
    state.policies[0]!.status = "archived";
    const result = await call(networkProcedures.getNetworkPolicy, { policyId: "pp_1" }, { context: makeContext() });
    expect(result.readOnly).toBe(true);
  });
});

describe("PUT /api/v1/policies/{policyId}/network-policy", () => {
  it("设备通道一律 403 EC-29", async () => {
    const run = call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 1 },
      { context: makeContext({ device: true }) },
    );
    expect(await codeOf(run)).toBe("EC-29");
  });

  it("member 账号 → 403 EC-29", async () => {
    state.deviceRole = "member";
    const context = makeContext();
    context.headers.set("x-test-device-id", "dev_1");
    const run = call(networkProcedures.putNetworkPolicy, { policyId: "pp_1", expectedRevision: 1 }, { context });
    expect(await codeOf(run)).toBe("EC-29");
  });

  it("只读字段出现 → 422 EC-64 并回传字段名", async () => {
    const run = call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 1, revision: 9 },
      { context: makeContext() },
    );
    expect(await codeOf(run)).toBe("EC-64");
    expect(await dataOf(run)).toMatchObject({ readOnlyFields: ["revision"] });
  });

  it("缺 `Idempotency-Key` → 422 EC-55", async () => {
    const run = call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 1, timeoutMs: 6000 },
      { context: makeContext({ key: null }) },
    );
    expect(await codeOf(run)).toBe("EC-55");
  });

  it("非 500 步进 → 422 EC-64 `field=timeoutMs`", async () => {
    const run = call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 1, timeoutMs: 5200 },
      { context: makeContext() },
    );
    expect(await codeOf(run)).toBe("EC-64");
    expect(await dataOf(run)).toMatchObject({ field: "timeoutMs" });
  });

  it("不安全上游优先报 EC-66", async () => {
    const run = call(
      networkProcedures.putNetworkPolicy,
      {
        policyId: "pp_1",
        expectedRevision: 1,
        timeoutMs: 5200,
        resolutionMode: "encrypted",
        dnsMode: "doh",
        upstreams: ["ftp://dns.example"],
      },
      { context: makeContext() },
    );
    expect(await codeOf(run)).toBe("EC-66");
  });

  it("版本冲突 → 409 EC-82 且带 `currentRevision`", async () => {
    state.policies[0]!.policyRevision = 7;
    const run = call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 3, timeoutMs: 6000 },
      { context: makeContext() },
    );
    expect(await codeOf(run)).toBe("EC-82");
    expect(await dataOf(run)).toMatchObject({
      reason: "policy_revision_conflict",
      currentRevision: 7,
    });
  });

  it("归档方案写入 → 422 EC-55 `reason=archived`", async () => {
    state.policies[0]!.status = "archived";
    const run = call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 1, timeoutMs: 6000 },
      { context: makeContext() },
    );
    expect(await codeOf(run)).toBe("EC-55");
    expect(await dataOf(run)).toMatchObject({ field: "policyId", reason: "archived" });
  });

  it("成功写入 → 200、revision 递增、ackState=pending、审计留痕", async () => {
    const result = await call(
      networkProcedures.putNetworkPolicy,
      { policyId: "pp_1", expectedRevision: 1, timeoutMs: 6000 },
      { context: makeContext() },
    );
    expect(result.revision).toBe(2);
    expect(result.replayed).toBe(false);
    expect(result.ackState).toBe("pending");
    expect(result.networkPolicy.timeoutMs).toBe(6000);
    expect(state.audits).toEqual([{ action: "network-policy.update", targetId: "pp_1" }]);
  });

  it("同键同体重放 → `replayed=true` 且不二次落库", async () => {
    const input = { policyId: "pp_1", expectedRevision: 1, timeoutMs: 6000 };
    await call(networkProcedures.putNetworkPolicy, input, { context: makeContext() });
    const replayed = await call(networkProcedures.putNetworkPolicy, input, { context: makeContext() });
    expect(replayed.replayed).toBe(true);
    expect(state.saves).toBe(1);
  });

  it("超过 10 次/分钟 → 429 `RATE_LIMITED`", async () => {
    // 每个请求打不同方案，避免 CAS 干扰，只观察账号级频控
    state.policies = Array.from({ length: 11 }, (_, index) => ({
      policyId: `pp_${index}`,
      accountId: "u-01",
      status: "active" as PolicyStatus,
      policyRevision: 1,
    }));
    let last = "";
    for (let index = 0; index < 11; index += 1) {
      const run = call(
        networkProcedures.putNetworkPolicy,
        { policyId: `pp_${index}`, expectedRevision: 1, timeoutMs: 6000 },
        {
          context: makeContext({
            key: `0192f0c0-0000-7000-8000-00000000${String(index).padStart(4, "0")}`,
          }),
        },
      );
      last = await codeOf(run);
      if (last === "RATE_LIMITED") break;
    }
    expect(last).toBe("RATE_LIMITED");
  });
});
