/**
 * P2-06 验收矩阵（契约 C-05 分页游标加密）。
 *
 * 真实 procedures + 真实 drizzle store（假 db）+ 真实游标编解码：
 * - 列表返回的 nextCursor 必须是不透明加密串（不含 `|`、可解出载荷）
 * - 明文游标 `2026-01-01T00:00:00Z|abc` → 422 `EC-55` 且 `data.field == "cursor"`
 * - 密钥轮换后旧游标 → 422（不得 500）
 */
import "@orpc/openapi/extensions/route";
import { call, os } from "@orpc/server";

import { beforeEach, describe, expect, it, mock } from "bun:test";

import { createDrizzleRuleDataStore } from "@/extensions/internal/rule-data/drizzle-store";
import type { RuleFileRow } from "@/extensions/internal/rule-data/service";
import { decodeCursor, encodeCursor, resetCursorCodec } from "@/lib/cursor";

const SECRET_A = "pagination-secret-a-".padEnd(40, "0");
const SECRET_B = "pagination-secret-b-".padEnd(40, "0");

/** 领域行夹具（同 drizzle-store.test 的 dbRow） */
function dbRow(overrides: Partial<RuleFileRow> = {}): RuleFileRow {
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

/** 可编程链式 builder：count 查询返回计数，列表查询返回行数组 */
function makeDb(rows: RuleFileRow[]): unknown {
  const chain = {
    from: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    for: () => chain,
    // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
    then: (resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown): Promise<unknown> => {
      try {
        return Promise.resolve(resolve(chain.countMode ? [{ n: rows.length }] : rows));
      } catch (error) {
        return reject ? Promise.resolve(reject(error)) : Promise.reject(error);
      }
    },
    countMode: false,
  };
  return {
    select: (fields?: Record<string, unknown>) => {
      chain.countMode = fields !== undefined;
      return chain;
    },
  };
}

const app = {
  userId: "u-1",
  deviceId: "dev-1",
};

/** 构造直调上下文（resHeaders 显式给 Headers，频控头写入用） */
function makeContext() {
  return {
    headers: new Headers({ authorization: "Bearer t" }),
    user: null,
    authType: "none" as const,
    requestId: "req-test",
    ip: "127.0.0.1",
    resHeaders: new Headers(),
  };
}

type ListProcedure = Parameters<typeof call>[0];

let listProcedure: ListProcedure;

beforeEach(async () => {
  process.env.CURSOR_SECRET = SECRET_A;
  resetCursorCodec();
  mock.restore();
  mock.module("@/extensions/internal/rule-data/middleware", () => ({
    appAuthMiddleware: os.$context().middleware(async ({ context, next }) => next({ context: { ...context, app } })),
    resolveAppAuth: async () => null,
  }));
  mock.module("@/extensions/internal/rule-data/runtime", () => ({
    getRuleDataRuntime: async () => ({
      store: createDrizzleRuleDataStore(makeDb([dbRow(), dbRow({ id: "f-2" })]) as never),
      storage: {},
    }),
  }));
  const { ruleDataRouter } = await import("@/extensions/internal/rule-data/procedures");
  listProcedure = ruleDataRouter.list as unknown as ListProcedure;
});

describe("C-05 分页游标加密（/v1/rules 列表）", () => {
  it("无游标：返回加密 nextCursor，可解出 {v:1,at,id}", async () => {
    const page = (await call(listProcedure, { limit: 1 }, { context: makeContext() })) as {
      nextCursor: string | null;
    };
    expect(page.nextCursor).not.toBeNull();
    expect(page.nextCursor).not.toContain("|");
    expect(decodeCursor(page.nextCursor!)).toMatchObject({
      v: 1,
      at: "2026-01-02T00:00:00.000Z",
      id: "f-1",
    });
  });

  it("明文游标（历史格式）→ 422 EC-55，data.field = cursor", async () => {
    const failure = call(listProcedure, { cursor: "2026-01-01T00:00:00Z|abc", limit: 5 }, { context: makeContext() });
    await expect(failure).rejects.toMatchObject({
      code: "EC-55",
      data: { field: "cursor" },
    });
  });

  it("密钥轮换后旧游标 → 422 EC-55（不 500）", async () => {
    const stale = encodeCursor({ v: 1, at: "2026-01-01T00:00:00.000Z", id: "f-1" });
    process.env.CURSOR_SECRET = SECRET_B;
    resetCursorCodec();
    const failure = call(listProcedure, { cursor: stale, limit: 5 }, { context: makeContext() });
    await expect(failure).rejects.toMatchObject({ code: "EC-55" });
  });

  it("合法加密游标 → 正常分页", async () => {
    const cursor = encodeCursor({ v: 1, at: "2026-01-02T00:00:00.000Z", id: "f-1" });
    const page = (await call(listProcedure, { cursor, limit: 5 }, { context: makeContext() })) as {
      items: unknown[];
    };
    expect(page.items).toHaveLength(2);
  });
});
