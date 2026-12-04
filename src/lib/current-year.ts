/**
 * 当前年份（版权信息用）。
 *
 * 不缓存为模块级常量：服务端进程长期存活，模块级 `new Date()` 会把首年
 * 冻结进整个进程；每次调用重新求值以匹配当前请求时间。
 *
 * @returns 当前公历年
 */
export function currentYear(): number {
  return new Date().getFullYear();
}
