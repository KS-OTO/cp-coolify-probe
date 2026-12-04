/**
 * oRPC 共享 Schema 测试（src/server/schemas/common.ts）
 *
 * - paginationInputSchema：coerce 字符串、默认值、pageSize ≤100 上限
 * - paginationOutputSchema / idParamSchema / successOutputSchema
 */
import { describe, it, expect } from "bun:test";

import { idParamSchema, paginationInputSchema, paginationOutputSchema, successOutputSchema } from "./common";

describe("paginationInputSchema（分页入参）", () => {
  it("coerce 字符串页码与每页条数", () => {
    const parsed = paginationInputSchema.parse({ page: "3", pageSize: "50" });
    expect(parsed).toEqual({ page: 3, pageSize: 50 });
  });

  it("缺省时使用默认值 page=1 pageSize=20", () => {
    expect(paginationInputSchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it("pageSize 超过 100 拒绝", () => {
    expect(paginationInputSchema.safeParse({ pageSize: 101 }).success).toBe(false);
  });

  it("page/pageSize 非正整数拒绝", () => {
    expect(paginationInputSchema.safeParse({ page: 0 }).success).toBe(false);
    expect(paginationInputSchema.safeParse({ page: -1 }).success).toBe(false);
    expect(paginationInputSchema.safeParse({ page: 1.5 }).success).toBe(false);
    expect(paginationInputSchema.safeParse({ pageSize: 0 }).success).toBe(false);
  });
});

describe("paginationOutputSchema（分页响应）", () => {
  it("接受合法分页形状", () => {
    expect(paginationOutputSchema.parse({ total: 10, page: 1, pageSize: 20 })).toEqual({
      total: 10,
      page: 1,
      pageSize: 20,
    });
  });

  it("total 为负或 page 非正拒绝", () => {
    expect(paginationOutputSchema.safeParse({ total: -1, page: 1, pageSize: 20 }).success).toBe(false);
    expect(paginationOutputSchema.safeParse({ total: 0, page: 0, pageSize: 20 }).success).toBe(false);
  });
});

describe("idParamSchema（ID 路径参数）", () => {
  it("接受非空字符串", () => {
    expect(idParamSchema.parse({ id: "abc123" })).toEqual({ id: "abc123" });
  });

  it("空字符串拒绝", () => {
    expect(idParamSchema.safeParse({ id: "" }).success).toBe(false);
  });
});

describe("successOutputSchema（通用成功响应）", () => {
  it("ok 必须是字面量 true", () => {
    expect(successOutputSchema.parse({ ok: true })).toEqual({ ok: true });
    expect(successOutputSchema.safeParse({ ok: false }).success).toBe(false);
  });
});
