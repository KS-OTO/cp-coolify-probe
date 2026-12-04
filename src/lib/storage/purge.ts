/**
 * 用户注销对象清理（A-26；W7 流程在用户删除钩子中调用）。
 *
 * 从 `src/actions/uploads.ts` 拆出：对象枚举/删除是存储层职责，Server Action
 * 文件只保留头像上传下载与读取授权编排。
 */
import { readdir, rm } from "node:fs/promises";
import { join, resolve as resolvePath, sep } from "node:path";

import { errnoCode } from "@/lib/errors";
import { resolveScopeDriver, SCOPE_CATALOG } from "@/lib/storage/registry";
import type { StorageDriver, StorageScopeDef } from "@/lib/storage/types";

/** 归属目录前缀合法用户段（拒空段/多点段/分隔符，防清理越界） */
const OWNER_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * 响应后再写告警日志：避免 console.warn 阻塞调用方返回。
 *
 * @param message - 日志前缀
 * @param payload - 结构化上下文（不含凭据）
 */
function warnLater(message: string, payload: unknown): void {
  queueMicrotask(() => console.warn(message, payload));
}

/**
 * 清理单个归属 scope（跳过共享前缀/非 local 驱动/未配置驱动）。
 *
 * @param scope - scope 声明
 * @param userId - 已校验的用户 ID
 * @param root - 本地存储根目录
 * @returns 已删除文件数（跳过为 0）
 */
async function purgeOwnedScope(
  scope: StorageScopeDef,
  userId: string,
  root: string,
  template: string = scope.pathTemplate,
): Promise<number> {
  const templateSegments = template.split("/");
  const ownerIndex = templateSegments.indexOf("{ownerId}");
  if (ownerIndex < 0) return 0; // 共享内容区前缀（content-*）非用户归属，不清理
  let driver: StorageDriver;
  try {
    driver = await resolveScopeDriver(scope.id);
  } catch (error) {
    warnLater("[uploads] purge：scope 驱动未配置，跳过", { scope: scope.id, error });
    return 0;
  }
  if (driver.name !== "local") {
    warnLater("[uploads] purge：非 local 驱动无对象枚举接口，跳过（平台生命周期兜底）", {
      scope: scope.id,
      driver: driver.name,
    });
    return 0;
  }
  const prefix = templateSegments.map((segment) => (segment === "{ownerId}" ? userId : segment));
  const absolute = resolvePath(root, ...prefix);
  if (!absolute.startsWith(root + sep)) {
    throw new Error(`purgeUserStorageObjects：路径越出存储根：${scope.id}`);
  }
  try {
    const entries = await readdir(absolute, { recursive: true, withFileTypes: true });
    const deleted = entries.filter((entry) => entry.isFile()).length;
    await rm(absolute, { recursive: true, force: true });
    return deleted;
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return 0;
    throw error;
  }
}

/**
 * 清理用户对象并吞掉失败（管理端删除路径用；失败只告警，不阻断账号状态）。
 *
 * @param userId - 用户 ID
 */
export async function purgeUserStorageObjectsObserved(userId: string): Promise<void> {
  try {
    await purgeUserStorageObjects(userId);
  } catch (error) {
    console.warn("[storage] 管理端删除用户后清理对象失败", {
      userId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * 用户注销对象清理（**W7 流程须在用户删除钩子中调用本函数**，本文件
 * 不接线 `src/data/users.ts`）。
 *
 * 遍历 SCOPE_CATALOG 全部带 `{ownerId}` 的归属 scope（public + presign），
 * 按各自 scope 的 DB 路由解析驱动：local 驱动先做绝对路径包含性双重校验（与
 * drivers/local 同规则），再递归统计文件数并删除 `{root}/{前缀}/{userId}`
 * 目录树（ENOENT 视为成功）；s3 等远端驱动无对象枚举接口，本期跳过并告警
 * （平台侧按前缀生命周期规则兜底）；单 scope 驱动未配置仅跳过该 scope。
 *
 * @param userId - 用户 ID（必须是单段合法键段）
 * @returns deleted：已删除的对象（文件）数
 * @throws Error userId 非法（空/多段/穿越），拒绝任何越界删除
 */
export async function purgeUserStorageObjects(userId: string): Promise<{ deleted: number }> {
  if (!OWNER_SEGMENT_PATTERN.test(userId)) {
    throw new Error(`purgeUserStorageObjects：非法用户 ID ${JSON.stringify(userId)}`);
  }
  // 本地存储根目录：与 drivers/local 同一 env 约定与包含性规则
  const root = resolvePath(
    process.env.STORAGE_LOCAL_ROOT || join(process.cwd(), "data", "uploads"),
  );
  let deleted = 0;
  for (const scope of Object.values(SCOPE_CATALOG)) {
    deleted += await purgeOwnedScope(scope, userId, root);
    for (const legacy of scope.legacyPathTemplates ?? []) {
      deleted += await purgeOwnedScope(scope, userId, root, legacy);
    }
  }
  return { deleted };
}
