import { ORPCError } from "@orpc/server";

/**
 * 用户故事：作为 UI 组件，我希望所有 Server Action 返回统一的成功/失败信封，
 * 以便用同一套 useActionState 消费逻辑处理全部管理端操作（W13-c）。
 *
 * 验收标准：
 * - ORPCError 且 code ∈ PASS_THROUGH_CODES → 原样透传 code/message
 * - 非 ORPCError / 兜底码 → INTERNAL_ERROR + 模糊文案
 * - PASS_THROUGH_CODES 覆盖全部全局与业务错误码
 */
import { describe, it, expect } from "bun:test";

import { ActionResult, PASS_THROUGH_CODES, toActionResult } from "./action-result";

describe("ActionResult 薄壳信封（W13-c）", () => {
  it("ORPCError 透传白名单内的 code 与 message", () => {
    const result = toActionResult(new ORPCError("NOT_FOUND", { message: "用户不存在" }), "查询失败");

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("NOT_FOUND");
    expect(result.error?.message).toBe("用户不存在");
  });

  it("非 ORPCError 异常归一 INTERNAL_ERROR + 模糊文案（不泄露内部细节）", () => {
    const result = toActionResult(new Error("connect ECONNREFUSED 10.0.0.1:5432"), "查询失败");

    expect(result.error?.code).toBe("INTERNAL_ERROR");
    expect(result.error?.message).toBe("查询失败");
  });

  it("PASS_THROUGH_CODES 覆盖全局 7 码 + VALIDATION_ERROR", () => {
    for (const code of [
      "BAD_REQUEST",
      "VALIDATION_ERROR",
      "UNAUTHORIZED",
      "FORBIDDEN",
      "NOT_FOUND",
      "CONFLICT",
      "RATE_LIMITED",
    ]) {
      expect(PASS_THROUGH_CODES[code]).toBe(true);
    }
  });

  it("ActionResult 泛型默认 unknown（信封形状契约）", () => {
    const ok: ActionResult = { ok: true, data: { anything: 1 } };
    const typed: ActionResult<{ id: string }> = { ok: true, data: { id: "x" } };

    expect(ok.ok).toBe(true);
    expect(typed.data?.id).toBe("x");
  });
});
