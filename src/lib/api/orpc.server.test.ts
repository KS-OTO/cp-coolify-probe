/**
 * 用户故事：作为 Server Action 开发者，我希望服务端 oRPC 客户端以请求级
 * 上下文直调 procedures，以便鉴权/审计/限流键与 API 通道同口径（W13-a）。
 *
 * 验收标准：
 * - buildActionContext 经唯一解析器 `@/lib/net/client-ip` 得到 ip（A-25：
 *   多段链未配受信网段 fail-closed，不再取左值）
 * - 降级链：x-forwarded-for → x-real-ip → "unknown"
 * - user 占位 null / authType "none" / requestId 每次调用刷新（防跨请求串上下文）
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

// 必须在模块导入前 mock（项目测试约定：server-only 由 test-setup 预载 mock，
// next/headers 需按请求注入不同头，故在此显式 mock）
mock.module("server-only", () => ({}));

const mockHeaders = mock(async () => new Headers());
mock.module("next/headers", () => ({ headers: mockHeaders }));

// 动态导入为规则例外（模块加载边界测试）：mock.module 必须先于被测模块求值，
// 静态导入会被提升导致 mock 晚于模块初始化（项目既有 action 测试同款模式）
const { buildActionContext } = await import("./orpc.server");

describe("oRPC 服务端客户端（W13-a）", () => {
  const savedTrusted = process.env.TRUSTED_PROXIES;
  beforeEach(() => {
    mockHeaders.mockImplementation(async () => new Headers());
    delete process.env.TRUSTED_PROXIES;
  });
  afterEach(() => {
    if (savedTrusted === undefined) delete process.env.TRUSTED_PROXIES;
    else process.env.TRUSTED_PROXIES = savedTrusted;
  });

  it("单值 x-forwarded-for（单跳直取）", async () => {
    mockHeaders.mockImplementation(async () => new Headers({ "x-forwarded-for": "203.0.113.7" }));
    expect((await buildActionContext()).ip).toBe("203.0.113.7");
  });

  it("多段链未配置受信网段 → fail-closed unknown（A-25：不再取左值，伪造失效）", async () => {
    mockHeaders.mockImplementation(async () => new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" }));
    expect((await buildActionContext()).ip).toBe("unknown");
  });

  it("配置 TRUSTED_PROXIES 后从右向左剥离受信跳（伪造左值不改变归属）", async () => {
    process.env.TRUSTED_PROXIES = "100.64.0.0/10";
    mockHeaders.mockImplementation(async () => new Headers({ "x-forwarded-for": "1.2.3.4, 203.0.113.7, 100.64.0.1" }));
    expect((await buildActionContext()).ip).toBe("203.0.113.7");
  });

  it("降级链：无 x-forwarded-for 时取 x-real-ip，再缺失时为 unknown", async () => {
    mockHeaders.mockImplementation(async () => new Headers({ "x-real-ip": "9.9.9.9" }));
    expect((await buildActionContext()).ip).toBe("9.9.9.9");

    mockHeaders.mockImplementation(async () => new Headers());
    expect((await buildActionContext()).ip).toBe("unknown");
  });

  it("user 占位 null / authType none / requestId 每次调用刷新", async () => {
    const first = await buildActionContext();
    const second = await buildActionContext();

    expect(first.user).toBeNull();
    expect(first.authType).toBe("none");
    expect(first.requestId).toBeDefined();
    expect(second.requestId).not.toBe(first.requestId);
  });
});
