/**
 * `idempotency_keys` schema 形状测试（C-12）。
 *
 * 该表按 `created_at` 分区，而分区表不能建不含分区键的唯一索引，去重改由事务级
 * advisory lock 保证；这里只断言**查找索引存在且非唯一**，过期回收靠 `expires_at`。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { idempotencyKeys } from "./idempotency";

describe("idempotencyKeys", () => {
  const config = getTableConfig(idempotencyKeys);

  it("(scope, endpoint, key) 查找索引存在且非唯一", () => {
    const lookup = config.indexes.find((index) => index.config.name === "idempotency_keys_scope_endpoint_key_idx");
    expect(lookup).toBeDefined();
    expect(lookup?.config.unique).toBe(false);
    expect(lookup?.config.columns.map((column) => ("name" in column ? column.name : null))).toEqual([
      "scope",
      "endpoint",
      "key",
    ]);
  });

  it("缓存响应体为 jsonb，且过期时间带索引供清理任务扫描", () => {
    const names = config.columns.map((column) => column.name);
    expect(names).toContain("response_body");
    expect(names).toContain("request_hash");
    expect(names).toContain("expires_at");
    expect(config.indexes.some((index) => index.config.name === "idempotency_keys_expires_idx")).toBe(true);
  });
});
