/**
 * `resolveClient` 单测：事务优先、缺省回落连接池。
 *
 * SQL 与 Drizzle 内部行为不做断言——这里只锁「谁被使用」这一条契约，
 * 因为幂等键表与业务写必须落在同一个事务里。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

/** 连接池替身 */
const pool = { kind: "pool" } as const;

mock.module("@/db", () => ({
  db: pool,
}));

const { resolveClient } = await import("./client");

describe("resolveClient", () => {
  it("传入事务时返回该事务（幂等键与业务写同事务的前提）", () => {
    const tx = { kind: "tx" } as unknown as Parameters<typeof resolveClient>[0];
    expect(resolveClient(tx)).toBe(tx);
  });

  it("省略时回落到连接池实例", () => {
    expect(resolveClient()).toBe(pool as never);
  });
});
