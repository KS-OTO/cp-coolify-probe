import type { SQL } from "drizzle-orm";

/**
 * A13 遗留规则文件读模型单测：桥接 SQL、keyset 探测、游标解析与空态。
 *
 * SQL 断言把 Drizzle 片段拍平成文本，只锁**结构性**子句（桥接条件、账号过滤、
 * 游标谓词、limit+1），不复述整条 SQL。
 */
import { beforeEach, describe, expect, it } from "bun:test";

import { encodeCursor, resetCursorCodec } from "@/lib/cursor";

import {
  listAdminAccountRuleFiles,
  parseAdminAccountRuleFileCursor,
  type AdminAccountRuleFileCursor,
  type AppAccountRuleFilesQueryClient,
} from "./app-account-rule-files";

/** 测试密钥（≥32 字符；生产由 `CURSOR_SECRET` 注入） */
const SECRET = "cursor-test-secret-".padEnd(40, "0");

/** 可注入客户端：记录 SQL 片段并按调用次序返回夹具 */
interface FakeClient extends AppAccountRuleFilesQueryClient {
  /** 每次 `execute` 收到的片段（按调用次序） */
  queries: SQL[];
}

/**
 * 造查询替身。
 *
 * @param responses - 第 n 次调用返回的行
 * @returns 客户端与已收片段
 */
function fakeClient(...responses: unknown[][]): FakeClient {
  const queries: SQL[] = [];

  return {
    queries,
    execute: (query: SQL) => {
      queries.push(query);

      return Promise.resolve(responses[queries.length - 1] ?? []);
    },
  };
}

/**
 * Drizzle 片段 → 文本（参数值以 `String` 展开）。
 *
 * @param query - SQL 片段
 * @returns 可断言的近似 SQL 文本
 */
function renderSql(query: SQL): string {
  return query.queryChunks
    .map((chunk) => {
      if (typeof chunk === "string") return chunk;
      const nested = chunk as { queryChunks?: unknown; value?: unknown };
      if (Array.isArray(nested.queryChunks)) return renderSql(chunk as SQL);

      return String(nested.value ?? String(chunk));
    })
    .join(" ");
}

/** 文件行夹具。 */
function fileRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "rf_demo0000000000001",
    name: "rules.jsonl",
    sizeBytes: 2048,
    lineCount: 120,
    version: 3,
    lastDeviceId: "dev_demo01",
    createdAt: new Date("2026-11-01T00:00:00.000Z"),
    updatedAt: new Date("2026-11-20T00:00:00.000Z"),
    ...overrides,
  };
}

/** 一行全 NULL（账号存在但无桥接/无文件）。 */
function emptyRow(): Record<string, unknown> {
  return {
    id: null,
    name: null,
    sizeBytes: null,
    lineCount: null,
    version: null,
    lastDeviceId: null,
    createdAt: null,
    updatedAt: null,
  };
}

beforeEach(() => {
  process.env.CURSOR_SECRET = SECRET;
  resetCursorCodec();
});

describe("listAdminAccountRuleFiles", () => {
  it("账号不存在（零行）时返回 null", async () => {
    const client = fakeClient([]);
    const page = await listAdminAccountRuleFiles({
      accountId: "acc_missing",
      limit: 20,
      client,
    });

    expect(page).toBeNull();
    const text = renderSql(client.queries[0] as SQL);
    expect(text).toContain("FROM users AS u");
    expect(text).toContain("WHERE u.id =");
    expect(text).toContain("acc_missing");
    expect(text).toContain("r.user_id = u.id");
  });

  it("账号存在但无遗留身份时返回空页，不伪造文件", async () => {
    const client = fakeClient([emptyRow()]);
    const page = await listAdminAccountRuleFiles({
      accountId: "acc_demo",
      limit: 20,
      client,
    });

    expect(page).toEqual({ items: [], nextCursor: null });
  });

  it("行映射为展示字段，并按 limit+1 探测下一页", async () => {
    const client = fakeClient([
      fileRow(),
      fileRow({ id: "rf_demo0000000000002", updatedAt: new Date("2026-11-19T00:00:00.000Z") }),
    ]);
    const page = await listAdminAccountRuleFiles({
      accountId: "acc_demo",
      limit: 1,
      client,
    });

    expect(page?.items).toHaveLength(1);
    expect(page?.items[0]).toEqual({
      id: "rf_demo0000000000001",
      name: "rules.jsonl",
      sizeBytes: 2048,
      lineCount: 120,
      version: 3,
      lastDeviceId: "dev_demo01",
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
      updatedAt: new Date("2026-11-20T00:00:00.000Z"),
    });

    const text = renderSql(client.queries[0] as SQL);
    expect(text).toMatch(/LIMIT\s+2\b/);
    expect(text).toContain("ORDER BY r.updated_at DESC, r.id DESC");
    expect(text).not.toContain("r.updated_at <");

    const cursor = parseAdminAccountRuleFileCursor(page?.nextCursor ?? "");
    expect(cursor).toEqual({
      id: "rf_demo0000000000001",
      updatedAt: new Date("2026-11-20T00:00:00.000Z"),
    });
  });

  it("恰好取满一页（无多余行）时 nextCursor 为 null", async () => {
    const client = fakeClient([fileRow()]);
    const page = await listAdminAccountRuleFiles({
      accountId: "acc_demo",
      limit: 1,
      client,
    });

    expect(page?.items).toHaveLength(1);
    expect(page?.nextCursor).toBeNull();
  });

  it("带游标时追加严格小于的 keyset 谓词", async () => {
    const cursor: AdminAccountRuleFileCursor = {
      updatedAt: new Date("2026-11-20T00:00:00.000Z"),
      id: "rf_demo0000000000001",
    };
    const client = fakeClient([fileRow({ id: "rf_demo0000000000000" })]);
    await listAdminAccountRuleFiles({
      accountId: "acc_demo",
      limit: 20,
      cursor,
      client,
    });

    const text = renderSql(client.queries[0] as SQL);
    expect(text).toContain("r.updated_at <");
    expect(text).toContain("r.updated_at =");
    expect(text).toContain("2026-11-20T00:00:00.000Z");
    expect(text).toContain("r.id <");
    expect(text).toContain("rf_demo0000000000001");
    expect(text).toMatch(/LIMIT\s+21\b/);
  });

  it("原生驱动返回字符串时间与 bigint 时归一化为 Date/number 并可编码游标", async () => {
    const client = fakeClient([
      fileRow({ id: "rf_b", updatedAt: "2026-11-19T00:00:00.000Z", sizeBytes: "4096", lineCount: "0" }),
      fileRow({ id: "rf_a", updatedAt: "2026-11-18T00:00:00.000Z", sizeBytes: "512", lineCount: "9" }),
    ]);

    const page = await listAdminAccountRuleFiles({ accountId: "acc_demo", limit: 1, client });

    expect(page?.items).toHaveLength(1);
    expect(page?.items[0]?.updatedAt).toBeInstanceOf(Date);
    expect(page?.items[0]?.createdAt).toBeInstanceOf(Date);
    expect(page?.items[0]?.sizeBytes).toBe(4096);
    expect(page?.items[0]?.lineCount).toBe(0);
    expect(typeof page?.nextCursor).toBe("string");
    expect(parseAdminAccountRuleFileCursor(page?.nextCursor ?? "")).toEqual({
      updatedAt: new Date("2026-11-19T00:00:00.000Z"),
      id: "rf_b",
    });
  });
});

describe("parseAdminAccountRuleFileCursor", () => {
  it("往返编码后可还原更新时间和 id", () => {
    const token = encodeCursor({
      v: 1,
      updatedAt: "2026-11-20T00:00:00.000Z",
      id: "rf_demo0000000000001",
    });

    expect(parseAdminAccountRuleFileCursor(token)).toEqual({
      updatedAt: new Date("2026-11-20T00:00:00.000Z"),
      id: "rf_demo0000000000001",
    });
  });

  it("非法串、缺字段、版本不符与坏日期都返回 null", () => {
    expect(parseAdminAccountRuleFileCursor("not-a-cursor")).toBeNull();
    expect(parseAdminAccountRuleFileCursor(encodeCursor({ v: 1, updatedAt: "2026-11-20T00:00:00.000Z" }))).toBeNull();
    expect(
      parseAdminAccountRuleFileCursor(
        encodeCursor({ v: 2 as 1, updatedAt: "2026-11-20T00:00:00.000Z", id: "rf_demo" }),
      ),
    ).toBeNull();
    expect(parseAdminAccountRuleFileCursor(encodeCursor({ v: 1, updatedAt: "not-a-date", id: "rf_demo" }))).toBeNull();
  });
});
