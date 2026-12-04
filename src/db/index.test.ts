/**
 * 用户故事：作为系统，我需要初始化 Drizzle ORM 数据库连接客户端，
 * 以便通过 postgres-js 驱动以连接池方式访问 PostgreSQL 数据库。
 *
 * 用户故事：作为系统，我需要确保服务端代码隔离，
 * 通过 `import "server-only"` 阻止数据库连接实例泄漏到客户端 bundle。
 *
 * 用户故事：作为运维者，我希望开发环境打印 SQL 但凭据类绑定参数以 `[REDACTED]`
 * 落日志（SEC-3），生产环境不打印。
 *
 * 用户故事：作为认证邮件 Outbox，我需要复用 Better Auth adapter 的当前事务提交边界：
 * 事务上下文仅在回调内可见、异常后自动清理；无活动事务时必须显式报错。
 * （缺少 DATABASE_URL 的启动失败路径见 index.missing-env.test.ts——模块求值错误
 * 会被 Bun 缓存，无法在同一文件内二次求值。）
 */
import { afterAll, beforeAll, describe, expect, it, mock, spyOn } from "bun:test";

// Mock server-only（无操作模块）
mock.module("server-only", () => ({}));

// Mock @/db/schema（schema barrel，阻止真实模块被加载）
mock.module("@/db/schema", () => ({
  users: { name: "users" },
  accounts: { name: "accounts" },
  sessions: { name: "sessions" },
  verifications: { name: "verifications" },
}));

// Mock postgres-js 驱动
const postgresSpy = mock((connectionString: string, options?: Record<string, unknown>) => {
  return { connectionString, options, end: mock(() => Promise.resolve()) };
});

mock.module("postgres", () => ({ default: postgresSpy }));

// Mock drizzle-orm/postgres-js
const drizzleSpy = mock((client: unknown, options?: Record<string, unknown>) => {
  return {
    client,
    options,
    select: mock(),
    insert: mock(),
    update: mock(),
    delete: mock(),
    query: {},
    transaction: mock(),
  };
});

mock.module("drizzle-orm/postgres-js", () => ({
  drizzle: drizzleSpy,
}));

/** 取被测模块传给驱动的连接选项（首次求值即模块加载时） */
function driverOptions(spy: typeof postgresSpy): Record<string, unknown> {
  const options = spy.mock.calls[0]?.[1];
  if (!options) throw new Error("postgres 驱动未被调用");
  return options;
}

/** 取被测模块传给 drizzle 的实例选项 */
function drizzleOptions(): Record<string, unknown> {
  const options = drizzleSpy.mock.calls[0]?.[1];
  if (!options) throw new Error("drizzle 未被调用");
  return options;
}

const originalNodeEnv = process.env.NODE_ENV;

describe("Drizzle 数据库连接 (src/db/index.ts)", () => {
  beforeAll(() => {
    process.env.DATABASE_URL = "postgres://test:test@localhost:5432/testdb";
    // dev 模式分支（打码日志器 + 驱动 debug 回调）需要在模块求值前生效
    process.env.NODE_ENV = "development";
  });

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it("正确设置环境变量后应该成功初始化并导出 db 实例", async () => {
    process.env.DATABASE_URL = "postgres://test:test@localhost:5432/testdb";

    const mod = await import("@/db/index");

    expect(mod.db).toBeDefined();
  });

  it("postgres 客户端和 drizzle 实例应正确配置（连接字符串 + 连接池 + schema）", async () => {
    // 所有依赖 mock 的验证合并在一个测试中，避免 Bun 模块缓存导致的 mock 状态不一致
    process.env.DATABASE_URL = "postgres://user:pass@host:5432/mydb";

    await import("@/db/index");

    // 验证 postgres 连接参数
    const innerCallArgs = postgresSpy.mock.calls[0] as unknown[];
    // 由于模块缓存，此处获取的是首次导入时的连接字符串
    expect(innerCallArgs?.[0]).toBeString();

    const innerOptions = driverOptions(postgresSpy);
    expect(innerOptions.max).toBe(10);
    expect(innerOptions.idle_timeout).toBe(20);
    expect(innerOptions.connect_timeout).toBe(10);
    expect(innerOptions.prepare).toBe(false);
    expect(innerOptions.max_lifetime).toBe(300);
    expect(innerOptions.keep_alive).toBe(30);

    // 验证 drizzle 接收了 schema
    expect(drizzleOptions().schema).toBeDefined();
  });

  it("dev 模式下 postgres 客户端挂载 debug 回调（SQL 追踪）", async () => {
    await import("@/db/index");

    const debug = driverOptions(postgresSpy).debug;
    expect(typeof debug).toBe("function");
    // 空实现：调用不影响连接（仅满足驱动的回调契约）
    expect(() => (debug as () => void)()).not.toThrow();
  });

  it("dev 模式下注入打码日志器：SQL 打印时敏感参数替换为 [REDACTED]", async () => {
    await import("@/db/index");

    const logger = drizzleOptions().logger as {
      logQuery: (query: string, params: unknown[]) => void;
    };
    expect(typeof logger?.logQuery).toBe("function");

    const logSpy = spyOn(console, "log").mockImplementation(() => {});
    try {
      logger.logQuery('select * from "users" where "password" = $1', ["plain-text-secret"]);

      // 断言必须在 mockRestore 之前（restore 会一并清空调用记录）
      expect(logSpy).toHaveBeenCalledTimes(1);
      const [, query, , params] = logSpy.mock.calls[0] as [string, string, string, unknown[]];
      expect(query).toContain("password");
      expect(params).toEqual(["[REDACTED]"]);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("应该导出 Database 类型别名", async () => {
    process.env.DATABASE_URL = "postgres://localhost/test";

    const mod = await import("@/db/index");

    // Database 是类型，运行时通过 db 的存在性间接验证
    expect(mod.db).toBeDefined();
  });

  it("认证事务上下文仅在回调内可见且异常后清理", async () => {
    const { requireCurrentAuthTransaction, withCurrentAuthTransaction } = await import("@/db/index");
    const tx = { insert: mock() };

    expect(() => requireCurrentAuthTransaction()).toThrow("Auth email outbox requires an active transaction");
    await expect(
      withCurrentAuthTransaction(tx as never, async () => {
        expect(requireCurrentAuthTransaction()).toBe(tx);
        await Promise.resolve();
        expect(requireCurrentAuthTransaction()).toBe(tx);
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(() => requireCurrentAuthTransaction()).toThrow("Auth email outbox requires an active transaction");
  });

  it("getCurrentAuthTransaction：无事务返回 null（lenient 版），回调内返回当前事务", async () => {
    const { getCurrentAuthTransaction, withCurrentAuthTransaction } = await import("@/db/index");
    const tx = { insert: mock() };

    // issue #77：lenient 版供「有 / 无事务」分支决策（outbox 降级路径）使用
    expect(getCurrentAuthTransaction()).toBeNull();
    await withCurrentAuthTransaction(tx as never, async () => {
      expect(getCurrentAuthTransaction()).toBe(tx);
    });
    expect(getCurrentAuthTransaction()).toBeNull();
  });
});
