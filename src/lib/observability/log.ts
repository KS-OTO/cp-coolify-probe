/**
 * 轻量日志出口（Server Action / Route Handler 用）。
 *
 * react-doctor `server-after-nonblocking` 约束：Action 内不直接写 console
 * 副作用——统一经本出口按 LOG_LEVEL 输出（默认 info 及以上可见 warn）。
 */

/** 级别权重表（LOG_LEVEL 语义） */
const levelWeight: Record<string, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * 输出 warn 级日志（带 scope 前缀；级别高于等于 warn 时可见）。
 *
 * @param scope - 模块标识（如 `uploads`）
 * @param message - 稳定的中文事件描述（不含敏感值）
 * @param payload - 附加上下文（调用方保证已脱敏）
 */
export function logWarn(scope: string, message: string, payload?: unknown): void {
  // 每次调用时读取（测试可在导入后切换 LOG_LEVEL）
  const level = (process.env.LOG_LEVEL ?? "info").toLowerCase();
  if ((levelWeight[level] ?? 20) <= 30) {
    // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- scope/message 为已构造单串
    console.warn(`[${scope}] ${message}`, payload ?? "");
  }
}
