/**
 * 规则数据存储适配（issue #110 / #179）：document scope 物理路由。
 *
 * 直接消费模板层 storage registry（零模板改动）：
 * - 总开关关闭 / 未绑定 / DB 不可用：local 驱动（publicUrl 经 /api/uploads）
 * - 绑定 S3 后端：COS/OSS/S3 兼容（私有读 + 预签名）
 *
 * 每次调用都经 registry 解析（registry 自带配置 TTL + 驱动缓存），因此 admin
 * 修改路由后不会永久持有旧驱动。
 */
import { resolveScopeDriver, type StorageResolutionOptions } from "@/lib/storage/registry";
import type { StorageDriver } from "@/lib/storage/types";

/**
 * 组装 document scope 驱动。
 *
 * @param options - 解析选项（本地 env / 测试 loader）
 * @returns document scope 绑定的驱动
 * @throws Error `STORAGE_MISCONFIGURED`（绑定后端不可用）
 */
export async function createRuleDataStorage(
  options: StorageResolutionOptions = {},
): Promise<StorageDriver> {
  return resolveScopeDriver("document", options);
}
