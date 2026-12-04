/**
 * API Key 列表排序测试（src/data/api-keys-sort.ts）
 *
 * 覆盖：契约白名单 → Drizzle orderBy 表达式、多来源合并比较器与缺省排序
 * （createdAt desc 向后兼容）。
 */
import { describe, expect, it } from "bun:test";

import { apiKeys } from "@/db/schema/api-keys";

import { apiKeyOrderBy, compareApiKeyOrder, DEFAULT_API_KEY_SORT, type ApiKeySort } from "./api-keys-sort";

/** 提取 orderBy SQL 的列名与方向（StringChunk 尾部为 " asc"/" desc"；drizzle 内部结构无公开类型） */
function readOrder(sql: unknown): { column?: string; direction?: string } {
  if (typeof sql !== "object" || sql === null || !("queryChunks" in sql)) return {};
  const { queryChunks } = sql;
  if (!Array.isArray(queryChunks)) return {};
  const chunks: unknown[] = queryChunks;
  const column = chunks
    .filter(
      (chunk): chunk is { name: string } =>
        typeof chunk === "object" && chunk !== null && "name" in chunk && typeof chunk.name === "string",
    )
    .map((chunk) => chunk.name);
  const direction = chunks
    .flatMap((chunk) => {
      if (typeof chunk !== "object" || chunk === null || !("value" in chunk)) return [];
      return Array.isArray(chunk.value) ? chunk.value : [];
    })
    .map((value) => String(value).trim())
    .find((value) => value === "asc" || value === "desc");
  return {
    ...(column[0] ? { column: column[0] } : {}),
    ...(direction ? { direction } : {}),
  };
}

const columns = { createdAt: apiKeys.createdAt, name: apiKeys.name };

describe("apiKeyOrderBy（排序描述 → Drizzle orderBy）", () => {
  it("缺省 createdAt desc", () => {
    expect(DEFAULT_API_KEY_SORT).toEqual({ field: "createdAt", direction: "desc" });
    expect(readOrder(apiKeyOrderBy(DEFAULT_API_KEY_SORT, columns))).toEqual({
      column: "created_at",
      direction: "desc",
    });
  });

  it("name asc", () => {
    expect(readOrder(apiKeyOrderBy({ field: "name", direction: "asc" }, columns))).toEqual({
      column: "name",
      direction: "asc",
    });
  });

  it("createdAt asc / name desc 方向可切换", () => {
    expect(readOrder(apiKeyOrderBy({ field: "createdAt", direction: "asc" }, columns))).toEqual({
      column: "created_at",
      direction: "asc",
    });
    expect(readOrder(apiKeyOrderBy({ field: "name", direction: "desc" }, columns))).toEqual({
      column: "name",
      direction: "desc",
    });
  });
});

describe("compareApiKeyOrder（多来源合并比较）", () => {
  const alpha = { name: "alpha", createdAt: new Date("2026-01-01") };
  const zeta = { name: "zeta", createdAt: new Date("2026-03-01") };

  it("缺省按 createdAt desc", () => {
    expect(compareApiKeyOrder(alpha, zeta)).toBeGreaterThan(0);
    expect(compareApiKeyOrder(zeta, alpha)).toBeLessThan(0);
  });

  it("显式 createdAt asc", () => {
    const sort: ApiKeySort = { field: "createdAt", direction: "asc" };
    expect(compareApiKeyOrder(alpha, zeta, sort)).toBeLessThan(0);
  });

  it("name asc / desc", () => {
    const asc: ApiKeySort = { field: "name", direction: "asc" };
    const desc: ApiKeySort = { field: "name", direction: "desc" };
    expect(compareApiKeyOrder(alpha, zeta, asc)).toBeLessThan(0);
    expect(compareApiKeyOrder(alpha, zeta, desc)).toBeGreaterThan(0);
  });

  it("同名按 createdAt 同方向兜底（合并结果稳定）", () => {
    const same = { ...alpha, createdAt: new Date("2026-02-01") };
    const asc: ApiKeySort = { field: "name", direction: "asc" };
    expect(compareApiKeyOrder(alpha, same, asc)).toBeLessThan(0);
    expect(compareApiKeyOrder(same, alpha, asc)).toBeGreaterThan(0);
    expect(compareApiKeyOrder(alpha, same, { ...asc, direction: "desc" })).toBeGreaterThan(0);
  });
});
