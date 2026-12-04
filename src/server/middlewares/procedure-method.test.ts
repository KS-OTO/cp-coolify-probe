/** procedure HTTP 方法判定：写语义 fail-safe。 */
import { describe, expect, it } from "bun:test";

import { isWriteProcedure, procedureMethod, procedureOpenApiPath } from "./procedure-method";

function procedureWithMethod(method: string) {
  return { "~orpc": { meta: { "~openapi": { method } } } };
}

function procedureWithPath(path: string) {
  return { "~orpc": { meta: { "~openapi": { path } } } };
}

describe("procedureMethod", () => {
  it("读取契约声明的 HTTP 方法", () => {
    expect(procedureMethod(procedureWithMethod("GET"))).toBe("GET");
    expect(procedureMethod(procedureWithMethod("DELETE"))).toBe("DELETE");
  });

  it("无 procedure 或无元数据时返回 undefined", () => {
    expect(procedureMethod(undefined)).toBeUndefined();
    expect(procedureMethod({})).toBeUndefined();
  });
});

describe("procedureOpenApiPath", () => {
  it("读取契约声明的 OpenAPI 路径", () => {
    expect(procedureOpenApiPath(procedureWithPath("/profile"))).toBe("/profile");
  });

  it("无 procedure / 无路径 / 坏元数据时返回 undefined", () => {
    expect(procedureOpenApiPath(undefined)).toBeUndefined();
    expect(procedureOpenApiPath({})).toBeUndefined();
    expect(procedureOpenApiPath({ "~orpc": { meta: null } })).toBeUndefined();
  });
});

describe("isWriteProcedure", () => {
  it("只把 POST/PATCH/PUT/DELETE 视为写操作", () => {
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
      expect(isWriteProcedure(procedureWithMethod(method))).toBe(true);
    }
    expect(isWriteProcedure(procedureWithMethod("GET"))).toBe(false);
  });

  it("缺少 method 元数据时按写操作处理", () => {
    expect(isWriteProcedure(undefined)).toBe(true);
    expect(isWriteProcedure({})).toBe(true);
  });
});
