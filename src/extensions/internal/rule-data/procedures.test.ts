/**
 * App 端 ruleDataRouter 单测（issue #110 §3）：oRPC 层行为——
 * 路由形状、未注入 app 的防御分支、限流、RuleDataError → ORPCError 映射、
 * 审计触发。领域逻辑本身由 service.test.ts 覆盖。
 */
import "@orpc/openapi/extensions/route";
import { call, ORPCError, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { RULE_DATA_READ_RATE_LIMIT } from "./quota";
import { RULE_DATA_READ_RATE_LIMITED_CODE, resetReadRateLimitState } from "./read-rate-limit";
import { RuleDataError, type RuleFileRow } from "./service";

// ─── 依赖 mock ───────────────────────────────────────────

/** 注入 ctx.app（由 call 的 context 透传）；app 缺省 → null（覆盖防御分支） */
mock.module("./middleware", () => ({
  appAuthMiddleware: os
    .$context<Record<string, unknown>>()
    .middleware(async ({ context, next }) => next({ context: { app: (context as { app?: unknown }).app ?? null } })),
}));

/** 可变 fake store/storage（用例按需覆写行为） */
const store = {
  countByUser: async () => 2,
  findByName: async () => null,
  findById: async () => row(),
  listByUser: async () => ({ items: [row()], nextCursor: null }),
  runInQuotaLock: async (_userId: string, fn: (count: number) => Promise<unknown>) => fn(3),
  insert: async () => {},
  remove: async () => {},
  adminStats: async () => ({ files: 1, users: 1, totalBytes: 1 }),
};
const storage = {
  putObject: async () => {},
  deleteObject: async () => {},
  presignGet: () => "https://signed.example.com/rule-data/x",
  publicUrl: (key: string) => `/api/uploads/${key}`,
};
mock.module("./runtime", () => ({
  getRuleDataRuntime: async () => ({ store, storage }),
}));

const mockRecordAudit = mock(async () => {});
mock.module("./audit", () => ({
  recordRuleDataAudit: (...args: unknown[]) => mockRecordAudit(...(args as [unknown])),
  bearerFromHeaders: () => null,
}));

// mock.module 必须先于被测模块执行（bun:test 装配顺序）——静态 import 无法满足
const { ruleDataRouter } = await import("./procedures");

// ─── 测试数据 ─────────────────────────────────────────────

function row(overrides: Partial<RuleFileRow> = {}): RuleFileRow {
  return {
    id: "f-1",
    userId: "u-1",
    name: "rules.jsonl",
    objectKey: "rule-data/u-1/f-1/v1.jsonl",
    version: 1,
    sizeBytes: 10,
    lineCount: 1,
    sha256: "a".repeat(64),
    lastDeviceId: "dev-1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    ...overrides,
  };
}

/** call 所需 context（app 注入 + headers 供审计） */
function ctx(userId = "u-1") {
  return {
    app: {
      userId,
      deviceId: "dev-1",
      source: "jwt-direct" as const,
    },
    headers: new Headers({ authorization: "Bearer tok" }),
    ip: "1.2.3.4",
    user: null,
    authType: "none" as const,
    requestId: "req-1",
  };
}

const NO_APP_CTX = {
  headers: new Headers(),
  ip: "1.2.3.4",
  user: null,
  authType: "none" as const,
  requestId: "req-1",
};

const jsonlBytes = () => new TextEncoder().encode('{"a":1}\n');

beforeEach(() => {
  // 读端点限流为进程内滑窗，跨用例必须复位（除非用例显式压测）
  resetReadRateLimitState();
  // 复位 fake 行为（用例内的覆写不跨用例泄漏）
  store.countByUser = async () => 2;
  store.findByName = async () => null;
  store.findById = async () => row();
  store.listByUser = async () => ({ items: [row()], nextCursor: null });
  store.runInQuotaLock = async (_userId: string, fn: (count: number) => Promise<unknown>) => fn(3);
  store.insert = async () => {};
  store.remove = async () => {};
  storage.putObject = async () => {};
  storage.deleteObject = async () => {};
  storage.presignGet = () => "https://signed.example.com/rule-data/x";
  mockRecordAudit.mockClear();
});

describe("ruleDataRouter 路由形状", () => {
  it("恰为五端点路由键", () => {
    expect(Object.keys(ruleDataRouter).toSorted()).toEqual(["downloadUrl", "list", "overwrite", "remove", "upload"]);
  });
});

describe("upload（US-A1）", () => {
  it("成功：返回 file + quota，触发 upload 审计", async () => {
    const result = await call(
      ruleDataRouter.upload,
      { file: new File([jsonlBytes()], "rules.jsonl"), name: "rules.jsonl" },
      { context: ctx("u-up") },
    );
    expect(result.file.name).toBe("rules.jsonl");
    expect(result.file.version).toBe(1);
    expect(result.quota).toEqual({ used: 4, max: 10 });
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    expect(mockRecordAudit.mock.calls[0]![0]).toMatchObject({
      action: "upload",
      userId: "u-up",
      fileId: expect.any(String),
      fileName: "rules.jsonl",
      deviceId: "dev-1",
    });
  });

  it("同名冲突 → VALIDATION_ERROR（NAME_TAKEN 模糊化）", async () => {
    store.findByName = async () => row({ id: "f-other" });
    const error = await call(
      ruleDataRouter.upload,
      { file: new File([jsonlBytes()], "rules.jsonl"), name: "rules.jsonl" },
      { context: ctx("u-up") },
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ORPCError);
    expect((error as ORPCError).code).toBe("VALIDATION_ERROR");
  });

  it("配额满（锁内计数 = 上限）→ QUOTA_EXCEEDED 且携带 quota 数据", async () => {
    store.runInQuotaLock = async (_userId: string, fn: (count: number) => Promise<unknown>) => fn(10);
    const error = await call(
      ruleDataRouter.upload,
      { file: new File([jsonlBytes()], "rules.jsonl"), name: "rules.jsonl" },
      { context: ctx("u-up") },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("QUOTA_EXCEEDED");
    expect((error as ORPCError).data).toEqual({ quota: { used: 10, max: 10 } });
  });

  it("未注入 app → UNAUTHORIZED 防御分支", async () => {
    const error = await call(
      ruleDataRouter.upload,
      { file: new File([jsonlBytes()], "rules.jsonl"), name: "rules.jsonl" },
      { context: NO_APP_CTX },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("UNAUTHORIZED");
  });
});

describe("list（US-A2）", () => {
  it("成功：items 转 DTO + quota 视图", async () => {
    const result = await call(ruleDataRouter.list, {}, { context: ctx() });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: "f-1",
      name: "rules.jsonl",
      createdAtIso: "2026-01-01T00:00:00.000Z",
    });
    expect(result.nextCursor).toBeNull();
    expect(result.quota).toEqual({ used: 2, max: 10 });
  });

  it("store 抛 NOT_FOUND → ORPCError 同码", async () => {
    store.listByUser = () => {
      throw new RuleDataError("NOT_FOUND", "资源不存在");
    };
    const error = await call(ruleDataRouter.list, {}, { context: ctx() }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("NOT_FOUND");
  });

  it("未注入 app → UNAUTHORIZED", async () => {
    const error = await call(ruleDataRouter.list, {}, { context: NO_APP_CTX }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("UNAUTHORIZED");
  });

  it("per-token 读限流：第 101 次 → RATE_LIMITED（稳定子码）", async () => {
    for (let index = 0; index < RULE_DATA_READ_RATE_LIMIT; index += 1) {
      await call(ruleDataRouter.list, {}, { context: ctx() });
    }
    const error = await call(ruleDataRouter.list, {}, { context: ctx() }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("RATE_LIMITED");
    expect((error as ORPCError).data).toEqual({ code: RULE_DATA_READ_RATE_LIMITED_CODE });
  });
});

describe("downloadUrl（US-A3）", () => {
  it("成功：预签名 URL + download 审计", async () => {
    const result = await call(ruleDataRouter.downloadUrl, { id: "f-1" }, { context: ctx() });
    expect(result.downloadUrl).toBe("https://signed.example.com/rule-data/x");
    expect(result.expiresAt).toBeTruthy();
    expect(mockRecordAudit.mock.calls[0]![0]).toMatchObject({
      action: "download",
      userId: "u-1",
      fileId: "f-1",
    });
  });

  it("越权/不存在 → NOT_FOUND", async () => {
    store.findById = async () => row({ userId: "u-other" });
    const error = await call(ruleDataRouter.downloadUrl, { id: "f-1" }, { context: ctx() }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("NOT_FOUND");
  });

  it("未注入 app → UNAUTHORIZED", async () => {
    const error = await call(ruleDataRouter.downloadUrl, { id: "f-1" }, { context: NO_APP_CTX }).catch(
      (e: unknown) => e,
    );
    expect((error as ORPCError).code).toBe("UNAUTHORIZED");
  });
});

describe("legacy 写接口退役（P5-03）", () => {
  it("PUT /rules/{id}：鉴权通过即 403 EC-45 且带退役标记", async () => {
    const error = await call(
      ruleDataRouter.overwrite,
      { id: "f-1", file: new File([jsonlBytes()], "rules.jsonl") },
      { context: ctx("u-ow") },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-45");
    expect((error as ORPCError).message).toBe("该接口在 v2.0 已下线，请改用策略条目接口");
    expect((error as ORPCError).data).toEqual({
      feature: "legacy_rule_writes",
      state: "retired",
      successor: "/api/v1/policies/{policyId}/entries",
    });
  });

  it("DELETE /rules/{id}：同样 403 EC-45，且不触碰存储与审计", async () => {
    let removed = false;
    store.remove = async () => {
      removed = true;
    };
    const error = await call(ruleDataRouter.remove, { id: "f-1" }, { context: ctx("u-rm") }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("EC-45");
    expect(removed).toBe(false);
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it("PUT：未注入 app → UNAUTHORIZED（鉴权先于退役判定）", async () => {
    const error = await call(
      ruleDataRouter.overwrite,
      { id: "f-1", file: new File([jsonlBytes()], "rules.jsonl") },
      { context: NO_APP_CTX },
    ).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("UNAUTHORIZED");
  });

  it("DELETE：未注入 app → UNAUTHORIZED", async () => {
    const error = await call(ruleDataRouter.remove, { id: "f-1" }, { context: NO_APP_CTX }).catch((e: unknown) => e);
    expect((error as ORPCError).code).toBe("UNAUTHORIZED");
  });
});
