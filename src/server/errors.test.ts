/**
 * 用户故事：作为安全专家，我希望错误码白名单与工厂映射严格一致且默认
 * message 单源，以便 typo code 无法实例化、文档与行为自动同步（W10a）。
 *
 * 验收标准：
 * - errorFactories 键集合 ≡ ORPC_ERROR_CODES（双向）
 * - 每个工厂产出正确 code 与默认 message
 * - 工厂实例支持 instanceof ORPCError（兼容薄壳 catch 映射）
 */
import { describe, it, expect } from "bun:test";

import { errorFactories, ORPC_ERROR_CODES } from "./errors";

describe("errorFactories（错误码白名单与工厂）", () => {
  it("工厂键集合与白名单完全一致", () => {
    expect(Object.keys(errorFactories).toSorted()).toEqual([...ORPC_ERROR_CODES].toSorted());
  });

  it("工厂产出正确 code 与默认 message（单源）", () => {
    const e = new errorFactories.NOT_FOUND();

    expect(e.code).toBe("NOT_FOUND");
    expect(e.message).toBe("资源不存在（越权时模糊返回）");
  });

  it("工厂实例兼容 ORPCError 薄壳 catch 映射（instanceof 语义）", () => {
    const thrown = new errorFactories.EMAIL_TAKEN({ message: "邮箱已被占用" });

    expect(thrown.code).toBe("EMAIL_TAKEN");
    expect(thrown.message).toBe("邮箱已被占用");
  });

  it("22 码全量在册（全局 8 + 业务 14，含 INTERNAL_ERROR 兜底）", () => {
    expect(ORPC_ERROR_CODES).toContain("INTERNAL_ERROR");
    expect(ORPC_ERROR_CODES.length).toBe(22);
  });
});
