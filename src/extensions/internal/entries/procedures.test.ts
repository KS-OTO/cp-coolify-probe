/**
 * 条目域 procedures 单测（P2-02：APP API-19~API-22）。
 *
 * 顺序断言（APP 明文）：字段/语法校验 → 方案归属 → 幂等键 → 额度 → 频控 → 写入。
 * 外部依赖全部替身（条目 DAL / 策略 DAL / 幂等 / 账号映射 / 设备台账 / 审计），
 * 频控走真实滑窗，确保 429 与响应头语义不被 mock 掏空。
 */
import "@orpc/openapi/extensions/route";
import { ORPCError, call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

// ─── 依赖替身 ───────────────────────────────────────────

/** 与真实域错误同形（`instanceof` 语义来自同一 mock 模块） */
class FakeEntryDomainError extends Error {
  public readonly code:
    | "POLICY_NOT_FOUND"
    | "ARCHIVED"
    | "NOT_FOUND"
    | "DUPLICATE"
    | "CONFLICT"
    | "QUOTA_EXCEEDED"
    | "REVISION_CONFLICT"
    | "SOURCE_READONLY";
  public readonly conflicts: { entryId: string; kind: string; pattern: string }[];

  constructor(code: FakeEntryDomainError["code"], message: string, conflicts = []) {
    super(message);
    this.name = "EntryDomainError";
    this.code = code;
    this.conflicts = conflicts;
  }
}

/** 与真实幂等冲突错误同形 */
class FakeIdempotencyError extends Error {
  readonly code = "IDEMPOTENCY_CONFLICT";
}

const entryRecord = {
  entryId: "rle_00000000000000000000000001",
  policyId: "pp_01",
  kind: "blacklist" as const,
  entryType: "domain" as const,
  pattern: "ads.example.com",
  rawPattern: "ADS.Example.com",
  origin: "user" as const,
  sourceId: null,
  note: null,
  category: null,
  enabled: true,
  createdAt: new Date("2026-11-21T00:00:00.000Z"),
  updatedAt: new Date("2026-11-21T00:00:00.000Z"),
};

/** 条目 DAL 替身 */
const dal = {
  readEntry: mock(async () => null as typeof entryRecord | null),
  listEntries: mock(async () => [] as (typeof entryRecord)[]),
  createEntry: mock(async () => ({ record: { ...entryRecord }, reusedTombstone: false })),
  updateEntry: mock(async () => ({ ...entryRecord, note: "备注" })),
  deleteEntry: mock(async () => ({ tombstoneUntil: new Date("2027-02-19T00:00:00.000Z") })),
  countQuotaUsage: mock(async () => ({ blacklist: 0, whitelist: 0, total: 0 })),
};

/** 策略归属替身 */
const policies = { current: null as { accountId: string; status: string } | null };

/** 幂等替身：`mode` 控制冲突与重放 */
const idem = {
  mode: "fresh" as "fresh" | "replay" | "conflict",
  cached: null as { code: string; body: unknown } | null,
  hashes: [] as string[],
};

const audits = { events: [] as Record<string, unknown>[] };
const devices = { current: null as { status: string; role: string } | null };

mock.module("@/data/entries", () => ({
  EntryDomainError: FakeEntryDomainError,
  countQuotaUsage: dal.countQuotaUsage,
  readEntry: dal.readEntry,
  listEntries: dal.listEntries,
  createEntry: dal.createEntry,
  updateEntry: dal.updateEntry,
  deleteEntry: dal.deleteEntry,
}));

mock.module("@/data/policies", () => ({
  readPolicy: async () => policies.current,
}));

mock.module("@/data/idempotency", () => ({
  IdempotencyDomainError: FakeIdempotencyError,
  runIdempotent: async (input: {
    requestHash: string;
    run: (client: unknown) => Promise<{ code: string; body: unknown }>;
  }) => {
    idem.hashes.push(input.requestHash);
    if (idem.mode === "conflict") throw new FakeIdempotencyError("同键不同体");
    if (idem.mode === "replay") return { ...(idem.cached ?? { code: "OK", body: {} }), replayed: true };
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
}));

const { entriesRouter, resetEntryRateLimits } = await import("./procedures");

/** 合法 UUIDv7 */
const KEY = "0192f0c0-0000-7000-8000-0000000000bb";
const APP = { userId: "u-01", deviceId: null };

/** 构造上下文 */
function makeContext(options: { headers?: Record<string, string>; app?: unknown } = {}) {
  return {
    headers: new Headers({
      authorization: "Bearer jwt",
      "x-request-id": "req_1",
      ...options.headers,
    }),
    resHeaders: new Headers(),
    app: options.app === undefined ? APP : options.app,
    user: null,
    authType: "none",
    requestId: "req_1",
    traceId: "trace_1",
    ip: "127.0.0.1",
    signal: undefined,
  };
}

/** 取错误码 */
function codeOf(promise: Promise<unknown>): Promise<string> {
  return promise.then(
    () => "none",
    (error: unknown) => (error instanceof ORPCError ? error.code : "other"),
  );
}

beforeEach(() => {
  resetEntryRateLimits();
  policies.current = { accountId: "u-01", status: "active" };
  idem.mode = "fresh";
  idem.cached = null;
  idem.hashes = [];
  audits.events = [];
  devices.current = null;
  dal.readEntry.mockReset();
  dal.readEntry.mockImplementation(async () => null);
  dal.listEntries.mockReset();
  dal.listEntries.mockImplementation(async () => []);
  dal.createEntry.mockReset();
  dal.createEntry.mockImplementation(async () => ({ record: { ...entryRecord }, reusedTombstone: false }));
  dal.updateEntry.mockReset();
  dal.updateEntry.mockImplementation(async () => ({ ...entryRecord, note: "备注" }));
  dal.deleteEntry.mockReset();
  dal.deleteEntry.mockImplementation(async () => ({ tombstoneUntil: new Date("2027-02-19T00:00:00.000Z") }));
  dal.countQuotaUsage.mockReset();
  dal.countQuotaUsage.mockImplementation(async () => ({ blacklist: 0, whitelist: 0, total: 0 }));
});

describe("listEntries（API-19）", () => {
  it("返回读模型与额度快照", async () => {
    dal.listEntries.mockImplementation(async () => [{ ...entryRecord }]);
    const result = await call(entriesRouter.listEntries, { policyId: "pp_01" }, { context: makeContext() });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      entryId: "rle_00000000000000000000000001",
      pattern: "ADS.Example.com",
      normalizedPattern: "ads.example.com",
      ruleClass: "user_black",
      readOnly: false,
    });
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
    expect(result.quota).toEqual({ used: 0, limit: 5000 });
    expect(result.quotaBreakdown.community).toEqual({ used: 0, quota: 0 });
  });

  it("有下一页时回传锚点", async () => {
    dal.listEntries.mockImplementation(async () => [
      { ...entryRecord },
      { ...entryRecord, entryId: "rle_2", updatedAt: new Date("2026-11-20T00:00:00.000Z") },
    ]);
    const result = await call(
      entriesRouter.listEntries,
      { policyId: "pp_01", pageSize: 1 },
      { context: makeContext() },
    );
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).not.toBeNull();
  });

  it("方案不属于账号 → 403 EC-29", async () => {
    policies.current = { accountId: "u-other", status: "active" };
    expect(await codeOf(call(entriesRouter.listEntries, { policyId: "pp_01" }, { context: makeContext() }))).toBe(
      "EC-29",
    );
  });

  it("读频控 60 次后 429", async () => {
    const context = makeContext();
    for (let index = 0; index < 60; index += 1) {
      await call(entriesRouter.listEntries, { policyId: "pp_01" }, { context });
    }
    expect(await codeOf(call(entriesRouter.listEntries, { policyId: "pp_01" }, { context }))).toBe("RATE_LIMITED");
  });
});

describe("createEntry（API-20）", () => {
  it("写入成功：返回条目、额度与去重计数", async () => {
    const result = await call(
      entriesRouter.createEntry,
      { policyId: "pp_01", kind: "blacklist", pattern: "ADS.Example.com" },
      { context: makeContext({ headers: { "idempotency-key": KEY } }) },
    );
    expect(result.entry.normalizedPattern).toBe("ads.example.com");
    expect(result.compile).toEqual({ status: "ok", reason: null });
    expect(result.replayed).toBe(false);
    expect(audits.events.at(-1)).toMatchObject({ action: "entry.create" });
  });

  it("validateOnly 免幂等键，不写库", async () => {
    const result = await call(
      entriesRouter.createEntry,
      { policyId: "pp_01", kind: "whitelist", pattern: "shop.example.com", validateOnly: true },
      { context: makeContext() },
    );
    expect(result.entry.normalizedPattern).toBe("shop.example.com");
    expect(result.replayed).toBe(false);
    expect(dal.createEntry).not.toHaveBeenCalled();
  });

  it("缺幂等键 → 422 EC-55", async () => {
    expect(
      await codeOf(
        call(
          entriesRouter.createEntry,
          { policyId: "pp_01", kind: "blacklist", pattern: "ads.example.com" },
          { context: makeContext() },
        ),
      ),
    ).toBe("EC-55");
  });

  it("语法非法 → 422 EC-20", async () => {
    expect(
      await codeOf(
        call(
          entriesRouter.createEntry,
          { policyId: "pp_01", kind: "blacklist", pattern: "!!!" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-20");
  });

  it("白名单用正则 → 422 EC-55 type_not_allowed", async () => {
    expect(
      await codeOf(
        call(
          entriesRouter.createEntry,
          { policyId: "pp_01", kind: "whitelist", pattern: "/a.*/", entryType: "regex" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-55");
  });

  it("额度满 → 409 EC-22（先于频控）", async () => {
    dal.countQuotaUsage.mockImplementation(async () => ({
      blacklist: 5000,
      whitelist: 0,
      total: 5000,
    }));
    const error = await codeOf(
      call(
        entriesRouter.createEntry,
        { policyId: "pp_01", kind: "blacklist", pattern: "ads.example.com" },
        { context: makeContext({ headers: { "idempotency-key": KEY } }) },
      ),
    );
    expect(error).toBe("EC-22");
    expect(dal.createEntry).not.toHaveBeenCalled();
  });

  it("同表重复 → 409 EC-21", async () => {
    dal.createEntry.mockImplementation(async () => {
      throw new FakeEntryDomainError("DUPLICATE", "黑名单已存在同值条目");
    });
    expect(
      await codeOf(
        call(
          entriesRouter.createEntry,
          { policyId: "pp_01", kind: "blacklist", pattern: "ads.example.com" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-21");
  });

  it("幂等重放：回放缓存体并标记 replayed", async () => {
    idem.mode = "replay";
    idem.cached = {
      code: "OK",
      body: {
        entry: {
          entryId: "rle_00000000000000000000000001",
          kind: "blacklist",
          entryType: "domain",
          pattern: "ads.example.com",
          normalizedPattern: "ads.example.com",
          origin: "user",
          sourceId: null,
          enabled: true,
          readOnly: false,
          note: null,
          category: null,
          ruleClass: "user_black",
          createdAt: "2026-11-21T00:00:00.000Z",
          updatedAt: "2026-11-21T00:00:00.000Z",
        },
        compile: { status: "ok", reason: null },
        quota: { used: 1, limit: 5000 },
        quotaBreakdown: {
          blacklist: { used: 1, quota: 5000 },
          whitelist: { used: 0, quota: 5000 },
          community: { used: 0, quota: 0 },
          official: { used: 0, quota: 0 },
          total: { used: 1, quota: 5000 },
        },
        dedupedCount: 0,
        replayed: false,
      },
    };
    const result = await call(
      entriesRouter.createEntry,
      { policyId: "pp_01", kind: "blacklist", pattern: "ads.example.com" },
      { context: makeContext({ headers: { "idempotency-key": KEY } }) },
    );
    expect(result.replayed).toBe(true);
    expect(dal.createEntry).not.toHaveBeenCalled();
  });

  it("同键不同体 → 409 EC-98", async () => {
    idem.mode = "conflict";
    expect(
      await codeOf(
        call(
          entriesRouter.createEntry,
          { policyId: "pp_01", kind: "blacklist", pattern: "ads.example.com" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-98");
  });
});

describe("updateEntry（API-21）", () => {
  it("空补丁 → 422 EC-55 body/empty", async () => {
    expect(
      await codeOf(
        call(
          entriesRouter.updateEntry,
          { policyId: "pp_01", entryId: "rle_00000000000000000000000001" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-55");
  });

  it("来源条目 → 403 EC-29 且 hint=COPY_AS_USER", async () => {
    dal.readEntry.mockImplementation(async () => ({ ...entryRecord, origin: "source" }));
    dal.updateEntry.mockImplementation(async () => {
      throw new FakeEntryDomainError("SOURCE_READONLY", "来源条目只读，请复制为自定义条目");
    });
    const promise = call(
      entriesRouter.updateEntry,
      {
        policyId: "pp_01",
        entryId: "rle_00000000000000000000000001",
        note: "备注",
      },
      { context: makeContext({ headers: { "idempotency-key": KEY } }) },
    );
    await expect(promise).rejects.toMatchObject({
      code: "EC-29",
      data: { hint: "COPY_AS_USER" },
    });
  });

  it("条目不存在 → 404 EC-50", async () => {
    expect(
      await codeOf(
        call(
          entriesRouter.updateEntry,
          { policyId: "pp_01", entryId: "rle_missing", note: "备注" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-50");
  });

  it("乐观锁落后 → 409 EC-82 entry_revision_conflict", async () => {
    dal.readEntry.mockImplementation(async () => ({ ...entryRecord }));
    dal.updateEntry.mockImplementation(async () => {
      throw new FakeEntryDomainError("REVISION_CONFLICT", "条目已被修改，请刷新后重试");
    });
    const promise = call(
      entriesRouter.updateEntry,
      {
        policyId: "pp_01",
        entryId: "rle_00000000000000000000000001",
        note: "备注",
        expectedUpdatedAt: "2026-11-20T00:00:00.000Z",
      },
      { context: makeContext({ headers: { "idempotency-key": KEY } }) },
    );
    await expect(promise).rejects.toMatchObject({
      code: "EC-82",
      data: { reason: "entry_revision_conflict" },
    });
  });

  it("改 note 成功并审计", async () => {
    dal.readEntry.mockImplementation(async () => ({ ...entryRecord }));
    const result = await call(
      entriesRouter.updateEntry,
      { policyId: "pp_01", entryId: "rle_00000000000000000000000001", note: "备注" },
      { context: makeContext({ headers: { "idempotency-key": KEY } }) },
    );
    expect(result.entry.note).toBe("备注");
    expect(audits.events.at(-1)).toMatchObject({ action: "entry.update" });
  });
});

describe("deleteEntry（API-22）", () => {
  it("软删返回墓碑到期时间并审计", async () => {
    dal.readEntry.mockImplementation(async () => ({ ...entryRecord }));
    const result = await call(
      entriesRouter.deleteEntry,
      { policyId: "pp_01", entryId: "rle_00000000000000000000000001" },
      { context: makeContext({ headers: { "idempotency-key": KEY } }) },
    );
    expect(result.status).toBe("ok");
    expect(result.tombstoneUntil).toBe("2027-02-19T00:00:00.000Z");
    expect(audits.events.at(-1)).toMatchObject({ action: "entry.delete" });
  });

  it("条目不存在 → 404 EC-50", async () => {
    dal.deleteEntry.mockImplementation(async () => {
      throw new FakeEntryDomainError("NOT_FOUND", "条目不存在或已删除");
    });
    expect(
      await codeOf(
        call(
          entriesRouter.deleteEntry,
          { policyId: "pp_01", entryId: "rle_missing" },
          { context: makeContext({ headers: { "idempotency-key": KEY } }) },
        ),
      ),
    ).toBe("EC-50");
  });

  it("设备通道且非 master → 403 EC-29", async () => {
    devices.current = { status: "active", role: "member" };
    expect(
      await codeOf(
        call(
          entriesRouter.deleteEntry,
          { policyId: "pp_01", entryId: "rle_00000000000000000000000001" },
          {
            context: makeContext({
              app: { ...APP, deviceId: "dev_01" },
              headers: { "idempotency-key": KEY },
            }),
          },
        ),
      ),
    ).toBe("EC-29");
  });
});
