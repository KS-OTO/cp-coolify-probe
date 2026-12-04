/**
 * P2-01 验收矩阵（APP API-58 建集 / API-11 改名）——真实 procedures +
 * 真实账号通道 middleware，策略 DAL 换内存实现，幂等层换内存实现。
 *
 * 断言：建集 201 语义、额度优先于频控、同键重放不二次落库、改名 CAS、
 * 跨账号按不存在处理、审计留痕。
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

type Status = "active" | "archived";

/** 方案替身行 */
type PolicyRow = {
  policyId: string;
  accountId: string;
  name: string;
  status: Status;
  policyRevision: number;
  entriesRevision: number;
  networkPolicyRevision: number;
  mergeSpecVersion: string;
  createdAt: Date;
  updatedAt: Date;
};

const state = {
  policies: [] as PolicyRow[],
  audits: [] as { action: string; targetId: string }[],
  idempotency: new Map<string, { hash: string; body: unknown }>(),
  nextId: 1,
  device: null as { status: string; role: string } | null,
};

class PolicyDomainError extends Error {
  public readonly code: "NOT_FOUND" | "LIMIT_REACHED" | "REVISION_CONFLICT" | "ARCHIVED";

  constructor(code: "NOT_FOUND" | "LIMIT_REACHED" | "REVISION_CONFLICT" | "ARCHIVED") {
    super(code);
    this.name = "PolicyDomainError";
    this.code = code;
  }
}

mock.module("@/data/policies", () => ({
  PolicyDomainError,
  async countPolicies(accountId: string) {
    return state.policies.filter((row) => row.accountId === accountId && row.status === "active").length;
  },
  async listPolicies(accountId: string) {
    return state.policies.filter((row) => row.accountId === accountId);
  },
  async readPolicy(policyId: string) {
    return state.policies.find((row) => row.policyId === policyId) ?? null;
  },
  async createPolicy(input: { accountId: string; name: string; now: Date }) {
    if (state.policies.some((row) => row.accountId === input.accountId && row.status === "active")) {
      throw new PolicyDomainError("LIMIT_REACHED");
    }
    const row: PolicyRow = {
      policyId: `pp_${String(state.nextId).padStart(4, "0")}`,
      accountId: input.accountId,
      name: input.name,
      status: "active",
      policyRevision: 1,
      entriesRevision: 0,
      networkPolicyRevision: 1,
      mergeSpecVersion: "1",
      createdAt: input.now,
      updatedAt: input.now,
    };
    state.nextId += 1;
    state.policies.push(row);
    return row;
  },
  async renamePolicy(input: {
    policyId: string;
    accountId: string;
    name: string;
    expectedRevision?: number;
    now: Date;
  }) {
    const row = state.policies.find((item) => item.policyId === input.policyId && item.accountId === input.accountId);
    if (row === undefined) throw new PolicyDomainError("NOT_FOUND");
    if (row.status !== "active") throw new PolicyDomainError("ARCHIVED");
    if (input.expectedRevision !== undefined && input.expectedRevision !== row.policyRevision) {
      throw new PolicyDomainError("REVISION_CONFLICT");
    }
    const previousName = row.name;
    row.name = input.name;
    row.policyRevision += 1;
    row.updatedAt = input.now;
    return { record: row, previousName };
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
    run: (client: unknown) => Promise<{ code: number; body: unknown }>;
  }) {
    const slot = `${input.scope}|${input.endpoint}|${input.key}`;
    const cached = state.idempotency.get(slot);
    if (cached !== undefined) {
      if (cached.hash !== input.requestHash) {
        const { IdempotencyDomainError } = await import("@/data/idempotency");
        throw new IdempotencyDomainError("同键异体");
      }
      return { code: 200, body: cached.body, replayed: true };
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
  async readDevice() {
    return state.device === null
      ? null
      : { deviceId: "dev_01", accountId: null, name: "pixel", status: state.device.status, role: state.device.role };
  },
}));
/** 账号通道替身：`Bearer acct_<sub>` 即视为已通过 Casdoor 直验 */
mock.module("../../src/extensions/internal/rule-data/middleware", () => {
  /** 头部反解主体（供 direct 调用与 middleware 复用） */
  const principalFrom = (headers: Headers) => {
    const raw = headers.get("authorization") ?? "";
    return {
      userId: raw.replace(/^Bearer acct_/, ""),
      deviceId: headers.get("x-test-device-id"),
    };
  };
  return {
    appAuthMiddleware: os
      .$context<Record<string, unknown>>()
      .middleware(async ({ context, next }) =>
        next({ context: { app: principalFrom((context as { headers: Headers }).headers) } }),
      ),
    async resolveAppAuth(context: { headers: Headers }) {
      return principalFrom(context.headers);
    },
  };
});

const { policiesRouter, resetPolicyRateLimits } = await import("@/extensions/internal/policies/procedures");

/** 合法 UUIDv7 */
const KEY = "0192f0c0-0000-7000-8000-0000000000aa";

/** 构造请求上下文 */
function makeContext(
  options: {
    sub?: string;
    key?: string | null;
    deviceId?: string;
  } = {},
) {
  const { sub = "sub_1", key = KEY, deviceId } = options;
  const headers = new Headers({ authorization: `Bearer acct_${sub}` });
  if (key !== null) headers.set("idempotency-key", key);
  if (deviceId !== undefined) headers.set("x-test-device-id", deviceId);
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

beforeEach(() => {
  resetPolicyRateLimits();
  state.policies = [];
  state.audits = [];
  state.idempotency.clear();
  state.nextId = 1;
  state.device = null;
});

describe("策略域验收（APP API-58 / API-11）", () => {
  it("建集：名称 trim、policyRevision 1、审计与额度回填", async () => {
    const result = await call(policiesRouter.createPolicy, { name: "  家用  " }, { context: makeContext() });
    expect(result.policy.name).toBe("家用");
    expect(result.policy.policyRevision).toBe(1);
    expect(result.policy.entriesRevision).toBe(0);
    expect(result.limits.maxPolicies).toBe(1);
    expect(state.policies).toHaveLength(1);
    expect(state.audits[0]).toEqual({ action: "policy.create", targetId: result.policy.policyId });
  });

  it("第二个建集 → EC-72（唯一索引兜底），DAL 层不落库", async () => {
    await call(
      policiesRouter.createPolicy,
      { name: "第一个" },
      { context: makeContext({ key: "0192f0c0-0000-7000-8000-0000000000b1" }) },
    );
    expect(
      await codeOf(
        call(
          policiesRouter.createPolicy,
          { name: "第二个" },
          { context: makeContext({ key: "0192f0c0-0000-7000-8000-0000000000b2" }) },
        ),
      ),
    ).toBe("EC-72");
    expect(state.policies).toHaveLength(1);
  });

  it("同键重放：回同一方案且 replayed=true，不二次落库", async () => {
    const first = await call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() });
    const second = await call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() });
    expect(second.policy.policyId).toBe(first.policy.policyId);
    expect(second.replayed).toBe(true);
    expect(state.policies).toHaveLength(1);
    expect(state.audits).toHaveLength(1);
  });

  it("同键不同体 → EC-98", async () => {
    await call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() });
    expect(await codeOf(call(policiesRouter.createPolicy, { name: "办公" }, { context: makeContext() }))).toBe("EC-98");
  });

  it("改名：policyRevision+1、旧名回传、审计留痕", async () => {
    const created = await call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() });
    const renamed = await call(
      policiesRouter.renamePolicy,
      { policyId: created.policy.policyId, name: "家里", expectedRevision: 1 },
      { context: makeContext() },
    );
    expect(renamed.previousName).toBe("家用");
    expect(renamed.policy.policyRevision).toBe(2);
    expect(state.audits.map((item) => item.action)).toEqual(["policy.create", "policy.rename"]);
  });

  it("改名 CAS 不符 → EC-82", async () => {
    const created = await call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() });
    expect(
      await codeOf(
        call(
          policiesRouter.renamePolicy,
          { policyId: created.policy.policyId, name: "家里", expectedRevision: 99 },
          { context: makeContext() },
        ),
      ),
    ).toBe("EC-82");
  });

  it("跨账号改名 → EC-29（与不存在同响应）", async () => {
    const created = await call(
      policiesRouter.createPolicy,
      { name: "家用" },
      { context: makeContext({ sub: "sub_1" }) },
    );
    expect(
      await codeOf(
        call(
          policiesRouter.renamePolicy,
          { policyId: created.policy.policyId, name: "抢来的" },
          { context: makeContext({ sub: "sub_2" }) },
        ),
      ),
    ).toBe("EC-29");
  });

  it("设备绑定登录但角色 member → EC-29；主控放行", async () => {
    state.device = { status: "active", role: "member" };
    expect(
      await codeOf(
        call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext({ deviceId: "dev_01" }) }),
      ),
    ).toBe("EC-29");
    state.device = { status: "active", role: "master" };
    const result = await call(
      policiesRouter.createPolicy,
      { name: "家用" },
      { context: makeContext({ deviceId: "dev_01" }) },
    );
    expect(result.role).toBe("master");
  });

  it("缺 Idempotency-Key → EC-55 且不落库", async () => {
    expect(
      await codeOf(call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext({ key: null }) })),
    ).toBe("EC-55");
    expect(state.policies).toHaveLength(0);
  });
});
