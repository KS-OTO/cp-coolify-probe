/**
 * 认证邮件 Outbox 写入策略（issue #77 修复核心）。
 *
 * better-auth 1.7.3 的邮件通知回调并非都在 adapter 事务内执行：
 * - sign-up / 邮箱验证：`sendVerificationEmail` 在 `runWithTransaction` 回调内
 *   被 `runInBackgroundOrAwait` await，而后者 **catch 并吞掉回调异常**
 *   （better-auth 1.7.14 `context/create-context.mjs`）。因此「入队失败 →
 *   注册回滚」在运行时并不成立：事务照常提交，结果 = 用户已建 + 邮件未入队。
 *   事务通道仍把错误向上抛（便于将来官方改变语义），但调用方吞错是既成事实，
 *   失败只剩一条 better-auth 通用日志——排障请以本模块日志前缀为准；
 * - reset-password / forget-password：`onPasswordReset` / `sendResetPassword`
 *   在 adapter 事务之外执行，此前 `requireCurrentAuthTransaction()` 在该场景
 *   必抛 "Auth email outbox requires an active transaction"——reset-password
 *   整端点 500（令牌已先行消费、链路不可自愈，生产同样复现），forget-password
 *   则被 `runInBackgroundOrAwait` 吞错（重置邮件从未入队，静默缺陷）。
 *
 * 修复策略（判定准则：令牌消费与密码写入的原子性保持不变；邮件通知不得影响
 * 重置成败——通知失败可观测，不回滚不阻断主流程）：
 * 1. 有事务上下文 → 写入当前事务（与认证操作同事务提交）；失败向上抛出，
 *    但 better-auth 的 `runInBackgroundOrAwait` 会吞掉回调异常——注册不会回滚
 *    （见文件头「运行时语义」）；
 * 2. 无事务上下文 → 降级为连接池独立写入（单语句自带事务），失败仅经
 *    {@link AuthEmailOutboxDeps.onError} 观测后吞掉，不向上抛出。
 *
 * @remarks
 * 本模块仅依赖注入（类型导入在编译期擦除），可无 mock 直测；
 * 生产装配见 lib/auth/index.ts（注入 @/db 的 getCurrentAuthTransaction 与
 * @/data/email 的 createAuthEmailEventWriter）。
 */
import type { AuthEmailEventInput, AuthEmailEventWriter } from "@/data/email";
import type { Database, DatabaseTransaction } from "@/db";

/** Outbox 写入依赖（生产由 lib/auth/index.ts 装配；测试直接注入 stub） */
export interface AuthEmailOutboxDeps {
  /**
   * 当前事务读取器（无事务返回 null）。
   * 生产注入 @/db 的 getCurrentAuthTransaction（ALS，事务回调期间可见）。
   */
  getTransaction: () => DatabaseTransaction | null;
  /**
   * 写入器工厂（生产注入 @/data/email 的 createAuthEmailEventWriter）。
   * 事务上下文存在时以当前事务为通道调用。
   */
  createWriter: (tx: DatabaseTransaction | Database) => AuthEmailEventWriter;
  /**
   * 降级通道写入器（生产为 createAuthEmailEventWriter(db)，连接池单例）。
   * 单语句自带事务，成败独立于认证主流程。
   */
  standaloneWriter: AuthEmailEventWriter;
  /**
   * 降级写入失败观测器（默认 console.error 固定前缀，可注入替换断言）。
   * 仅在无事务上下文的降级路径失败时调用；不影响返回值。
   */
  onError?: (error: unknown) => void;
}

/**
 * 构建认证邮件 Outbox 的 insert 入口（better-auth emailOutbox.insert 装配点）。
 *
 * @param deps - 依赖注入（见 {@link AuthEmailOutboxDeps}）
 * @returns insert 闭包：签名与 AuthEmailEventWriter.insert 一致
 */
export function createAuthEmailOutboxInsert(
  deps: AuthEmailOutboxDeps,
): (input: AuthEmailEventInput) => Promise<{ id: string }> {
  const onError =
    deps.onError ??
    ((error: unknown): void => {
      // 固定前缀便于日志检索；通知未入队属可观测降级（人工/巡检介入重发），
      // 不得反向阻断认证主流程（issue #77 判定准则）
      console.error(
        "[auth:email-outbox] 无事务上下文降级写入失败（邮件未入队；不影响认证主流程）:",
        error,
      );
    });
  return async (input) => {
    const tx = deps.getTransaction();
    if (tx) {
      // 事务上下文存在：与认证操作同事务写入；失败向上抛出（是否回滚取决于
      // 官方调用方——sign-up 的 runInBackgroundOrAwait 会吞错，注册不回滚）
      return deps.createWriter(tx).insert(input);
    }
    // 无事务上下文（issue #77：reset-password / forget-password 通知回调场景）：
    // 降级为独立连接写入；失败仅观测不抛出——邮件通知不得影响重置成败
    try {
      return await deps.standaloneWriter.insert(input);
    } catch (error) {
      onError(error);
      // id 占位空串：调用方（better-auth 通知回调）不消费返回值
      return { id: "" };
    }
  };
}
