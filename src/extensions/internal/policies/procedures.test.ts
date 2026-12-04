/**
 * 策略域 procedures 单测（P2-01）：master 校验、字段校验、额度优先于频控、
 * 幂等冲突映射与错误码口径。
 *
 * 外部依赖全部替身（DAL / 幂等 / 账号映射 / 设备台账 / 审计）；
 * 频控走真实滑窗（`@/lib/contract/rate-limit` 纯函数），确保 429 与响应头语义不被 mock 掏空。
 */
import "@orpc/openapi/extensions/route";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

// ─── 依赖替身 ───────────────────────────────────────────

/** 与真实域错误同形（instanceof 语义来自同一 mock 模块） */
class FakePolicyDomainError extends Error {
  public readonly code: "NOT_FOUND" | "LIMIT_REACHED" | "REVISION_CONFLICT" | "ARCHIVED";

  constructor(code: "NOT_FOUND" | "LIMIT_REACHED" | "REVISION_CONFLICT" | "ARCHIVED") {
    super(code);
    this.name = "PolicyDomainError";
    this.code = code;
  }
}

/** 与真实幂等冲突错误同形 */
class FakeIdempotencyError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";
}

const record = {
  policyId: "pp_01",
  accountId: "user_1",
  name: "家用",
  status: "active" as const,
  policyRevision: 2,
  entriesRevision: 0,
  networkPolicyRevision: 1,
  mergeSpecVersion: "1",
  createdAt: new Date("2026-11-21T00:00:00.000Z"),
  updatedAt: new Date("2026-11-21T00:00:00.000Z"),
};

const dal = {
  countPolicies: mock(async () => 0),
  createPolicy: mock(async () => ({ ...record })),
  renamePolicy: mock(async () => ({
    record: { ...record, name: "家里", policyRevision: 3 },
    previousName: "家用",
  })),
};

/** 幂等替身：默认执行一次 run；`mode` 控制冲突与重放 */
const idem = {
  mode: "fresh" as "fresh" | "replay" | "conflict",
  cached: null as { code: number; body: unknown } | null,
  hashes: [] as string[],
};

const audits = { events: [] as Record<string, unknown>[] };

/** 设备台账替身 */
const devices = {
  current: null as { status: string; role: string } | null,
};

mock.module("@/data/policies", () => ({
  PolicyDomainError: FakePolicyDomainError,
  countPolicies: dal.countPolicies,
  createPolicy: dal.createPolicy,
  renamePolicy: dal.renamePolicy,
  readPolicy: async () => null,
  listPolicies: async () => [],
}));

mock.module("@/data/idempotency", () => ({
  IdempotencyDomainError: FakeIdempotencyError,
  runIdempotent: async (input: {
    requestHash: string;
    run: (client: unknown) => Promise<{ code: number; body: unknown }>;
  }) => {
    idem.hashes.push(input.requestHash);
    if (idem.mode === "conflict") throw new FakeIdempotencyError("同键不同体");
    if (idem.mode === "replay") {
      return { ...(idem.cached ?? { code: 200, body: {} }), replayed: true };
    }
    const result = await input.run({ tag: "tx" });
    idem.cached = result;
    return { ...result, replayed: false };
  },
}));

mock.module("@/data/devices", () => ({
  readDevice: async () => devices.current,
}));

mock.module("@/data/audit-logs", () => ({
  recordAuditEvent: async (event: Record<string, unknown>) => {
    audits.events.push(event);
  },
}));

mock.module("../rule-data/middleware", () => ({
  appAuthMiddleware: os
    .$context<Record<string, unknown>>()
    .middleware(async ({ context, next }) => next({ context: { app: (context as { app?: unknown }).app ?? null } })),
  resolveAppAuth: async () => null,
}));

const { policiesRouter, resetPolicyRateLimits } = await import("./procedures");

/** 合法 UUIDv7 */
const KEY = "0192f0c0-0000-7000-8000-0000000000aa";

/** 构造上下文（默认已登录账号通道） */
function makeContext(app: { userId: string; deviceId: string | null } | null = null) {
  const headers = new Headers({ "idempotency-key": KEY });
  return {
    headers,
    resHeaders: new Headers(),
    ip: "10.0.0.1",
    requestId: "req_test",
    user: null,
    authType: "none",
    app: app === null ? { userId: "user_1", deviceId: null } : app,
  };
}

/** 断言错误码 */
async function expectCode(run: Promise<unknown>, code: string): Promise<ORPCError> {
  const error = await run.catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(ORPCError);
  expect((error as ORPCError).code).toBe(code);
  return error as ORPCError;
}

beforeEach(() => {
  resetPolicyRateLimits();
  dal.countPolicies.mockClear();
  dal.countPolicies.mockImplementation(async () => 0);
  dal.createPolicy.mockReset();
  dal.createPolicy.mockImplementation(async () => ({ ...record }));
  dal.renamePolicy.mockReset();
  dal.renamePolicy.mockImplementation(async () => ({
    record: { ...record, name: "家里", policyRevision: 3 },
    previousName: "家用",
  }));
  idem.mode = "fresh";
  idem.cached = null;
  idem.hashes = [];
  audits.events = [];
  devices.current = null;
});

describe("createPolicy（APP API-58）", () => {
  it("建集成功：201 语义、角色 master、额度与上限回填、审计留痕", async () => {
    const result = await call(policiesRouter.createPolicy, { name: "  家用  " }, { context: makeContext() });
    expect(result.policy.policyId).toBe("pp_01");
    expect(result.role).toBe("master");
    expect(result.activePolicyId).toBe("pp_01");
    expect(result.networkPolicy.revision).toBe(1);
    expect(result.limits.maxPolicies).toBe(1);
    expect(result.quota.rule).toEqual({ used: 0, limit: 5000 });
    expect(result.replayed).toBe(false);
    // 名称已 trim 后落库
    expect(dal.createPolicy.mock.calls[0]?.[0]).toMatchObject({ name: "家用", accountId: "user_1" });
    expect(audits.events[0]?.action).toBe("policy.create");
  });

  it("额度优先于频控：已达 1 个方案 → EC-72，且不消耗频控", async () => {
    dal.countPolicies.mockImplementation(async () => 1);
    const error = await expectCode(
      call(policiesRouter.createPolicy, { name: "第二个" }, { context: makeContext() }),
      "EC-72",
    );
    expect(error.data).toMatchObject({ maxPolicies: 1 });
    // 三次都没消耗额度，第 4 次仍应是额度错误而不是 429
    for (let index = 0; index < 3; index += 1) {
      await expectCode(call(policiesRouter.createPolicy, { name: "第二个" }, { context: makeContext() }), "EC-72");
    }
    expect(dal.createPolicy).not.toHaveBeenCalled();
  });

  it("同一账号第 4 次建集 → 429 + Retry-After（额度放行时）", async () => {
    for (let index = 0; index < 3; index += 1) {
      await call(policiesRouter.createPolicy, { name: `方案${index}` }, { context: makeContext() });
    }
    const context = makeContext();
    const error = await expectCode(call(policiesRouter.createPolicy, { name: "第四次" }, { context }), "RATE_LIMITED");
    expect(error.data).toMatchObject({ code: "POLICY_WRITE_RATE_LIMITED" });
    expect(context.resHeaders.get("ratelimit-limit")).toBe("3");
  });

  it("名称非法（空 / 超 30 码点）→ 422 EC-55 + data.field", async () => {
    const empty = await expectCode(
      call(policiesRouter.createPolicy, { name: "   " }, { context: makeContext() }),
      "EC-55",
    );
    expect(empty.data).toMatchObject({ field: "name" });
    await expectCode(call(policiesRouter.createPolicy, { name: "x".repeat(31) }, { context: makeContext() }), "EC-55");
  });

  it("template 非 default（copy: 依赖条目域未落地）→ 422 + reason", async () => {
    const error = await expectCode(
      call(policiesRouter.createPolicy, { name: "复制", template: "copy:pp_01" }, { context: makeContext() }),
      "EC-55",
    );
    expect(error.data).toMatchObject({ field: "template", reason: "template_unsupported" });
  });

  it("缺幂等键 / 非 UUIDv7 → 422 EC-55（field=Idempotency-Key）", async () => {
    for (const key of [null, "not-a-uuid", "0192f0c0-0000-4000-8000-0000000000aa"]) {
      const context = makeContext();
      context.headers.delete("idempotency-key");
      if (key !== null) context.headers.set("idempotency-key", key);
      const error = await expectCode(call(policiesRouter.createPolicy, { name: "家用" }, { context }), "EC-55");
      expect(error.data).toMatchObject({ field: "Idempotency-Key" });
    }
    expect(dal.createPolicy).not.toHaveBeenCalled();
  });

  it("同键不同体 → 409 EC-98", async () => {
    idem.mode = "conflict";
    await expectCode(call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() }), "EC-98");
  });

  it("重放直接回缓存体且不重复写库/审计", async () => {
    idem.mode = "replay";
    idem.cached = {
      code: 201,
      body: {
        policy: {
          policyId: "pp_01",
          name: "家用",
          status: "active",
          policyRevision: 1,
          entriesRevision: 0,
          mergeSpecVersion: "1",
          createdAt: "2026-11-21T00:00:00.000Z",
          updatedAt: "2026-11-21T00:00:00.000Z",
        },
        ownerAccountId: "acc_01",
        role: "master",
        activePolicyId: "pp_01",
        networkPolicy: { revision: 1 },
        limits: { maxPolicies: 1 },
        quota: { rule: { used: 0, limit: 5000 } },
      },
    };
    const result = await call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() });
    expect(result.replayed).toBe(true);
    expect(dal.createPolicy).not.toHaveBeenCalled();
    expect(audits.events).toHaveLength(0);
  });

  it("设备绑定登录且角色为 member → 403 EC-29", async () => {
    devices.current = { status: "active", role: "member" };
    await expectCode(
      call(
        policiesRouter.createPolicy,
        { name: "家用" },
        { context: makeContext({ userId: "user_2", deviceId: "dev_02" }) },
      ),
      "EC-29",
    );
    expect(dal.createPolicy).not.toHaveBeenCalled();
  });

  it("设备已暂停 → 403 EC-29（不按 master 放行）", async () => {
    devices.current = { status: "suspended", role: "master" };
    await expectCode(
      call(
        policiesRouter.createPolicy,
        { name: "家用" },
        { context: makeContext({ userId: "user_2", deviceId: "dev_02" }) },
      ),
      "EC-29",
    );
  });

  it("DAL 报 LIMIT_REACHED（唯一索引兜底）→ EC-72", async () => {
    dal.createPolicy.mockImplementation(async () => {
      throw new FakePolicyDomainError("LIMIT_REACHED");
    });
    await expectCode(call(policiesRouter.createPolicy, { name: "家用" }, { context: makeContext() }), "EC-72");
  });
});

describe("renamePolicy（APP API-11）", () => {
  it("改名成功：回旧名、policyRevision+1、审计留痕", async () => {
    const result = await call(
      policiesRouter.renamePolicy,
      { policyId: "pp_01", name: "家里" },
      { context: makeContext() },
    );
    expect(result.previousName).toBe("家用");
    expect(result.policy.policyRevision).toBe(3);
    expect(result.replayed).toBe(false);
    expect(audits.events[0]?.action).toBe("policy.rename");
  });

  it("带 expectedRevision 透传给 DAL（CAS）", async () => {
    await call(
      policiesRouter.renamePolicy,
      { policyId: "pp_01", name: "家里", expectedRevision: 2 },
      { context: makeContext() },
    );
    expect(dal.renamePolicy.mock.calls[0]?.[0]).toMatchObject({ expectedRevision: 2 });
  });

  it("版本冲突 → 409 EC-82 + reason", async () => {
    dal.renamePolicy.mockImplementation(async () => {
      throw new FakePolicyDomainError("REVISION_CONFLICT");
    });
    const error = await expectCode(
      call(policiesRouter.renamePolicy, { policyId: "pp_01", name: "家里" }, { context: makeContext() }),
      "EC-82",
    );
    expect(error.data).toMatchObject({ reason: "policy_revision_conflict" });
  });

  it("方案不存在或跨账号 → 403 EC-29（不泄露存在性）", async () => {
    dal.renamePolicy.mockImplementation(async () => {
      throw new FakePolicyDomainError("NOT_FOUND");
    });
    await expectCode(
      call(policiesRouter.renamePolicy, { policyId: "pp_x", name: "家里" }, { context: makeContext() }),
      "EC-29",
    );
  });

  it("归档方案 → 422 EC-55（field=policyId, reason=archived）", async () => {
    dal.renamePolicy.mockImplementation(async () => {
      throw new FakePolicyDomainError("ARCHIVED");
    });
    const error = await expectCode(
      call(policiesRouter.renamePolicy, { policyId: "pp_01", name: "家里" }, { context: makeContext() }),
      "EC-55",
    );
    expect(error.data).toMatchObject({ field: "policyId", reason: "archived" });
  });

  it("名称非法 → 422，且不触发幂等层", async () => {
    await expectCode(
      call(policiesRouter.renamePolicy, { policyId: "pp_01", name: "   " }, { context: makeContext() }),
      "EC-55",
    );
    expect(idem.hashes).toHaveLength(0);
  });

  it("第 6 次改名 → 429（额度 5 次/分钟）", async () => {
    for (let index = 0; index < 5; index += 1) {
      await call(policiesRouter.renamePolicy, { policyId: "pp_01", name: `名字${index}` }, { context: makeContext() });
    }
    await expectCode(
      call(policiesRouter.renamePolicy, { policyId: "pp_01", name: "第六次" }, { context: makeContext() }),
      "RATE_LIMITED",
    );
  });
});
