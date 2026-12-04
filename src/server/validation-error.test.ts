import { ORPCError, ValidationError } from "@orpc/server";

/**
 * 校验错误整形（D8）验收：
 * - 输入校验失败的 issues 只落服务端日志，响应 message 稳定且不含字段路径；
 * - 输出校验失败同样不暴露 schema；
 * - 非校验错误保持原对象。
 */
import { describe, expect, it, mock } from "bun:test";

import { shapeValidationError } from "./validation-error";

function validationError(code: "BAD_REQUEST" | "INTERNAL_SERVER_ERROR") {
  return new ORPCError(code, {
    message: "Input validation failed",
    cause: new ValidationError({
      issues: [{ path: ["email"], message: "Invalid email" }],
    }),
  });
}

describe("shapeValidationError", () => {
  it("输入校验：不回传 issues，返回中文稳定 message", () => {
    const warn = mock(() => {});
    const original = console.warn;
    console.warn = warn;
    try {
      const shaped = shapeValidationError(validationError("BAD_REQUEST")) as ORPCError<"BAD_REQUEST", unknown>;
      expect(shaped.message).toBe("输入参数校验失败");
      expect(shaped.data).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      console.warn = original;
    }
  });

  it("输出校验：不回传 schema 细节", () => {
    const shaped = shapeValidationError(validationError("INTERNAL_SERVER_ERROR")) as ORPCError<
      "INTERNAL_SERVER_ERROR",
      unknown
    >;
    expect(shaped.message).toBe("服务响应校验失败");
    expect(shaped.data).toBeUndefined();
  });

  it("非校验错误原样返回", () => {
    const error = new ORPCError("NOT_FOUND", { message: "不存在" });
    expect(shapeValidationError(error)).toBe(error);
  });
});
