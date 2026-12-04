/**
 * 用户故事：作为系统，我需要认证邮件 Outbox 写入按「事务上下文有无」自动分流——
 * 有事务与认证操作同事务原子写（语义不变），无事务（reset-password /
 * forget-password 通知回调，issue #77）降级独立连接写且失败不阻断主流程。
 *
 * @remarks
 * 被测模块仅类型导入外部依赖（编译期擦除），全部依赖注入，无需模块 mock。
 */
import { describe, expect, it, mock } from "bun:test";

import { createAuthEmailOutboxInsert, type AuthEmailOutboxDeps } from "./email-outbox";

/** 事务通道 stub（身份对象，用于断言 createWriter 收到的通道） */
const txStub = { kind: "auth-transaction" } as never;

const input = {
  source: "better_auth",
  scenario: "password_changed",
  recipient: "user@example.test",
  variables: { timestamp: "2026-09-16T00:00:00.000Z" },
} as const;

/** 构建依赖：事务内 / 独立通道各自独立 insert stub，便于逐一断言 */
function buildDeps(overrides?: Partial<AuthEmailOutboxDeps>): {
  deps: AuthEmailOutboxDeps;
  txInsert: (input: typeof input) => Promise<{ id: string }>;
  standaloneInsert: (input: typeof input) => Promise<{ id: string }>;
  onError: (error: unknown) => void;
} {
  const txInsert = mock(async () => ({ id: "tx-id" }));
  const standaloneInsert = mock(async () => ({ id: "standalone-id" }));
  const onError = mock((_error: unknown) => {});
  const deps: AuthEmailOutboxDeps = {
    getTransaction: mock(() => null),
    createWriter: mock((channel: unknown) =>
      channel === txStub ? { insert: txInsert } : { insert: standaloneInsert },
    ),
    standaloneWriter: { insert: standaloneInsert },
    onError,
    ...overrides,
  };
  return { deps, txInsert, standaloneInsert, onError };
}

describe("认证邮件 Outbox 写入策略（lib/auth/email-outbox.ts）", () => {
  it("事务上下文存在 → 写入当前事务（createWriter(tx)），失败向上抛（回滚与否由官方调用方决定）", async () => {
    const { deps, txInsert, standaloneInsert } = buildDeps({
      getTransaction: () => txStub,
    });
    const insert = createAuthEmailOutboxInsert(deps);

    await expect(insert(input)).resolves.toEqual({ id: "tx-id" });
    expect(txInsert).toHaveBeenCalledWith(input);
    // 事务路径不触碰独立通道，也不触发观测器
    expect(standaloneInsert).not.toHaveBeenCalled();

    // 事务内失败 → 拒绝向上抛（不做降级吞错）；注：sign-up 的
    // runInBackgroundOrAwait 会吞掉该异常，故注册不会回滚（官方语义）
    const failing = buildDeps({
      getTransaction: () => txStub,
      createWriter: () => ({
        insert: mock(async (): Promise<{ id: string }> => {
          throw new Error("tx write failed");
        }),
      }),
    });
    await expect(createAuthEmailOutboxInsert(failing.deps)(input)).rejects.toThrow("tx write failed");
  });

  it("事务上下文缺失 → 降级独立写入（standaloneWriter），不触碰事务工厂通道", async () => {
    const { deps, txInsert, standaloneInsert } = buildDeps();
    const insert = createAuthEmailOutboxInsert(deps);

    await expect(insert(input)).resolves.toEqual({ id: "standalone-id" });
    expect(standaloneInsert).toHaveBeenCalledWith(input);
    expect(txInsert).not.toHaveBeenCalled();
  });

  it("降级写入失败 → 不抛出（返回 id 占位）且 onError 观测到错误（通知不阻断主流程）", async () => {
    const failure = new Error("standalone write failed");
    const { deps, onError } = buildDeps();
    deps.standaloneWriter = {
      insert: mock(async () => {
        throw failure;
      }),
    };
    const insert = createAuthEmailOutboxInsert(deps);

    await expect(insert(input)).resolves.toEqual({ id: "" });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);
  });

  it("默认观测器（未注入 onError）→ console.error 固定前缀且同样不抛出", async () => {
    const errorSpy = mock((_message: unknown, _error: unknown) => {});
    const originalError = console.error;
    console.error = errorSpy;
    try {
      const { deps } = buildDeps();
      delete deps.onError; // 走默认 console.error 分支
      deps.standaloneWriter = {
        insert: mock(async () => {
          throw new Error("boom");
        }),
      };

      await expect(createAuthEmailOutboxInsert(deps)(input)).resolves.toEqual({ id: "" });
      expect(errorSpy).toHaveBeenCalledTimes(1);
      const [message] = errorSpy.mock.calls[0] as [string, unknown];
      expect(message).toContain("[auth:email-outbox]");
    } finally {
      console.error = originalError;
    }
  });
});
