/**
 * 用户故事：作为系统，我需要把 better-auth 实例装配成进程级单例，
 * 并且让认证邮件落库按「事务上下文有无」自动分流——有事务走同事务
 * 原子写，无事务（reset-password / forget-password 通知回调，issue #77）
 * 降级连接池独立写，不再令重置端点 500。
 *
 * @remarks
 * index.ts 是装配层（含模块级 await），全部外部依赖在此 mock；
 * config / instance-cache / email-outbox / better-auth 工厂行为在各自测试中单测。
 * mock 注册必须先于被测模块加载，故此处用 `await import()`（Bun mock
 * 注册表要求）——静态 import 会被提升到 mock.module 之前执行。
 */
import { describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const mockBetterAuth = mock((options: unknown) => ({ options }));
mock.module("better-auth/minimal", () => ({ betterAuth: mockBetterAuth }));

const mockLoadOAuthProviders = mock(async () => [{ providerId: "google" }]);
const mockBuildAuthOptions = mock((options: unknown) => ({ built: options }));
mock.module("./config", () => ({
  buildAuthOptions: mockBuildAuthOptions,
  loadOAuthProviders: mockLoadOAuthProviders,
  // index.ts 顶层启动断言（A-04/A-85）——mock 域内直接放行
  assertAuthStartupConfig: () => {},
  // index.ts 的 A-04 fail-fast 消费点：与 config.ts 同口径的轻量实现（mock 域内）
  parseTrustedProxies: (raw?: string) =>
    (raw ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
}));

// 事务通道与独立通道的 insert stub 分开（装配正确性的观测点）
const mockTxInsert = mock(async () => ({ id: "tx-id" }));
const mockStandaloneInsert = mock(async () => ({ id: "standalone-id" }));
const mockCreateAuthEmailEventWriter = mock((channel: unknown) =>
  channel === mockTransaction ? { insert: mockTxInsert } : { insert: mockStandaloneInsert },
);
mock.module("@/data/email", () => ({ createAuthEmailEventWriter: mockCreateAuthEmailEventWriter }));

const mockTransaction = { kind: "current-auth-transaction" };
const mockDb = { kind: "pooled-db" };
/** 当前事务可变量（测试用例间切换「有 / 无事务上下文」场景） */
let currentTx: unknown = mockTransaction;
const mockGetCurrentAuthTransaction = mock(() => currentTx);
mock.module("@/db", () => ({
  db: mockDb,
  getCurrentAuthTransaction: mockGetCurrentAuthTransaction,
}));

const mockGetOrCreateGlobalPromise = mock(async (_key: string, factory: () => Promise<unknown>) => factory());
mock.module("./instance-cache", () => ({ getOrCreateGlobalPromise: mockGetOrCreateGlobalPromise }));

process.env.BETTER_AUTH_SECRET = "test-instance-secret";
process.env.BETTER_AUTH_URL = "https://auth.example.test";

const { auth } = await import("./index");

/** 取出 buildAuthOptions 收到的配置对象（mock 捕获，形状由本测试文件决定）。 */
function capturedAuthOptions(): Record<string, unknown> {
  const options = mockBuildAuthOptions.mock.calls[0]?.[0];
  if (typeof options !== "object" || options === null) {
    throw new Error("buildAuthOptions 未收到配置对象");
  }
  // 断言后的窄化：mock 捕获值，形状由本文件 mock 决定（非外部输入）
  const captured = options as Record<string, unknown>;
  return captured;
}

/** 取出配置里的 emailOutbox（先做运行时形状校验，再窄化签名）。 */
function capturedEmailOutbox(): { insert: (input: unknown) => Promise<unknown> } {
  const box = capturedAuthOptions().emailOutbox;
  if (typeof box !== "object" || box === null || !("insert" in box) || typeof box.insert !== "function") {
    throw new Error("emailOutbox.insert 不是函数");
  }
  // 为可调用性补签名：形状已由上面的运行时校验确认
  const outbox = box as { insert: (input: unknown) => Promise<unknown> };
  return outbox;
}

describe("auth 实例装配（lib/auth/index.ts）", () => {
  it("以配置构建 better-auth 实例并缓存于全局单例键", () => {
    expect(mockGetOrCreateGlobalPromise).toHaveBeenCalledWith("__authInstance", expect.any(Function));
    expect(mockGetOrCreateGlobalPromise).toHaveBeenCalledWith("__authOAuthProviders", expect.any(Function));
    expect(mockLoadOAuthProviders).toHaveBeenCalledTimes(1);
    expect(mockBetterAuth).toHaveBeenCalledTimes(1);

    const options = capturedAuthOptions();
    expect(options.secret).toBe("test-instance-secret");
    expect(options.url).toBe("https://auth.example.test");
    expect(options.oauthProviders).toEqual([{ providerId: "google" }]);
    expect(typeof capturedEmailOutbox().insert).toBe("function");
    // buildAuthOptions 的产物原样交给 betterAuth 工厂
    expect(mockBetterAuth).toHaveBeenCalledWith({ built: options });
    expect(auth).toBeDefined();
  });

  it("认证邮件写入绑定当前请求事务（有事务 → 同事务原子写）", async () => {
    const outbox = capturedEmailOutbox();
    const input = { to: "user@example.test", kind: "verify-email" };
    await outbox.insert(input);

    expect(mockGetCurrentAuthTransaction).toHaveBeenCalledTimes(1);
    expect(mockCreateAuthEmailEventWriter).toHaveBeenCalledWith(mockTransaction);
    expect(mockTxInsert).toHaveBeenCalledWith(input);
    // 有事务路径不触碰独立降级通道
    expect(mockStandaloneInsert).not.toHaveBeenCalled();
  });

  it("事务上下文缺失（issue #77 reset-password 场景）→ 装配层以连接池 db 降级写入", async () => {
    currentTx = null;
    // mock 状态跨用例累积：以调用次数增量断言（避免前序用例污染）
    const txWriterCallsBefore = mockCreateAuthEmailEventWriter.mock.calls.length;
    const txInsertCallsBefore = mockTxInsert.mock.calls.length;
    try {
      const outbox = capturedEmailOutbox();
      const input = { to: "reset@example.test", kind: "password_changed" };
      await outbox.insert(input);

      // 降级通道为装配期以 db 建好的独立写入器（不再以事务为通道建写入器）
      expect(mockCreateAuthEmailEventWriter.mock.calls.length).toBe(txWriterCallsBefore);
      expect(mockStandaloneInsert).toHaveBeenCalledWith(input);
      expect(mockTxInsert.mock.calls.length).toBe(txInsertCallsBefore);
    } finally {
      currentTx = mockTransaction;
    }
  });
});
