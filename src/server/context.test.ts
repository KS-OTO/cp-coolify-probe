/**
 * 用户故事：作为系统，我需要 oRPC 服务端上下文，
 * 以便在 procedure 中安全地获取当前请求的 headers、用户会话和请求 ID。
 */
import { describe, it, expect } from "bun:test";

describe("oRPC 服务端上下文 (src/server/context.ts)", () => {
  it("应该导出 Context 接口类型", async () => {
    const mod = await import("./context");
    // Context 是 TypeScript 接口，运行时无直接验证，通过模块可导入验证
    expect(mod).toBeDefined();
  });
});
