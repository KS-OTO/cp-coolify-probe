/**
 * 进程内滑动窗口限流器（Server Action / Route Handler 通用）。
 *
 * 与 src/server/middlewares 的 oRPC 限流器语义一致；独立实现以避免业务层
 * 传递依赖 @orpc/server。多实例部署需换共享存储（当前单实例部署可接受）。
 */

/**
 * 滑动窗口限流器（按任意键计数：userId / IP）。
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  /**
   * @param limit - 窗口内允许的最大请求数
   * @param windowMs - 窗口长度（毫秒）
   * @param now - 时钟源（默认 Date.now；测试注入确定性时钟，避免真实定时器）
   */
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * 记一次请求并判断是否放行。
   *
   * @param key - 限流键（userId / IP）
   * @returns 允许返回 true；超限返回 false
   */
  allow(key: string): boolean {
    const now = this.now();
    const windowStart = now - this.windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((ts) => ts > windowStart);
    if (recent.length >= this.limit) {
      this.buckets.set(key, recent);
      return false;
    }
    recent.push(now);
    this.buckets.set(key, recent);
    return true;
  }

  /**
   * 清空全部计数（运维重置/测试隔离用）。
   */
  reset(): void {
    this.buckets.clear();
  }
}
