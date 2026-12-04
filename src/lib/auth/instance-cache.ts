import { asRecord } from "@/lib/json";
/**
 * 全局原子 Promise 缓存（进程级单例构建）。
 *
 * dev 审计 ARCH-3：auth 实例 / oauth_providers 加载等"构建一次、复用多次"
 * 的昂贵操作统一走本工具——Promise 同步回填，并发调用共享同一次构建，
 * 消除"实例回填晚"竞态窗口内的重复查询+解密。
 *
 * @remarks
 * 挂载于 globalThis：dev 下 Turbopack 模块重求值时仍可跨请求复用
 * （生产环境模块只求值一次，必命中）。
 */

/**
 * 原子获取或创建全局 Promise。
 *
 * @param key - globalThis 缓存键（模块内约定，避免魔法字符串散落）
 * @param factory - 构建 Promise 的工厂（仅在首次调用时执行）
 * @returns 共享的 Promise（并发调用返回同一实例）
 */
export function getOrCreateGlobalPromise<T>(key: string, factory: () => Promise<T>): Promise<T> {
  // 生产 build 为模块单例（globalThis 共享，缓存命中）；dev 下 Turbopack
  // 每请求隔离 realm，跨请求缓存不可达（框架行为，查询频率由请求内原子性收敛）
  const slot = asRecord<Record<string, Promise<T> | undefined>>(globalThis);
  const existing = slot[key];
  if (existing) return existing;
  const created = factory();
  slot[key] = created;
  // 构建失败不滞留 rejected promise：清槽允许后续重试（实例/提供方加载可自愈）
  void (async () => {
    try {
      await created;
    } catch {
      if (slot[key] === created) delete slot[key];
    }
  })();
  return created;
}

/**
 * 清除全局 Promise 缓存（测试辅助；生产代码不应调用）。
 *
 * @param key - 缓存键；省略时清空全部 Promise 槽（非 Promise 全局状态保留）
 * @param slotOverride - 存储槽（默认 globalThis；测试注入隔离对象）
 */
export function clearGlobalPromiseCache(
  key?: string,
  slotOverride?: Record<string, unknown>,
): void {
  const slot: object = slotOverride ?? globalThis;
  if (key) {
    Reflect.deleteProperty(slot, key);
    return;
  }
  // 只清 Promise 槽：globalThis 上还有非 Promise 的认证状态（投递能力缓存、
  // 限流未解析计数等），按前缀一刀切会误删它们。
  for (const k of Object.keys(slot)) {
    if (Reflect.get(slot, k) instanceof Promise) Reflect.deleteProperty(slot, k);
  }
}
