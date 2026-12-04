/**
 * 规则数据运行时装配（惰性单例 store + 每次重解析 storage）。
 *
 * - store 挂 globalThis 防 dev Turbopack 重求值重复构造
 * - storage 每次经 registry 解析：admin 修改存储路由后不会永久持有旧驱动
 *   （registry 内部按配置版本缓存驱动，解析成本可控）
 * - DB 经惰性动态 import（仓库既有约定，见 src/server/procedures 头注）
 */
import { asRecord } from "@/lib/json";

import { createDrizzleRuleDataStore } from "./drizzle-store";
import type { RuleDataStorage, RuleDataStore } from "./service";
import { createRuleDataStorage } from "./storage";

interface RuleDataRuntime {
  store: RuleDataStore;
  storage: RuleDataStorage;
}

const globalForRuleData = asRecord<{ __ruleDataStore?: RuleDataStore }>(globalThis);

/**
 * 获取规则数据运行时（store 单例 + storage 即时解析）。
 *
 * @returns store 与当前存储驱动
 */
export async function getRuleDataRuntime(): Promise<RuleDataRuntime> {
  let store = globalForRuleData.__ruleDataStore;
  if (!store) {
    const { db } = await import("@/db");
    store = createDrizzleRuleDataStore(db);
    globalForRuleData.__ruleDataStore = store;
  }
  const storage = await createRuleDataStorage();
  return { store, storage };
}
