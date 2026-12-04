/**
 * 系统参数数据访问层（system_settings 键值表，契约 §12.1）。
 *
 * @remarks
 * - 仅限服务端调用
 * - 键值均为字符串（value 为 JSON 字符串，读取方按需解析）
 * - 不在此层做权限检查（由 procedure 层负责）
 */
import "server-only";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { systemSettings } from "@/db/schema/system-settings";

/** 系统参数更新入参 */
export type UpdateSystemSettingsInput = Record<string, string>;

/**
 * 读取全部系统参数（键值对平铺）。
 *
 * @returns 键值对 Record（无参数时返回空对象）
 */
export async function getAllSettings(): Promise<Record<string, string>> {
  const rows = await db
    .select({ key: systemSettings.key, value: systemSettings.value })
    .from(systemSettings);
  const result: Record<string, string> = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

/**
 * 批量更新系统参数（存在则更新，不存在则插入；不删除未提及的键）。
 *
 * L3 多角色审查：单事务批量执行——此前逐键独立 commit，中途失败会留下
 * 半写状态（如 site.name 已改而 security.* 未改），配置页表现为「部分生效」。
 *
 * @param settings - 待写入的键值对
 * @param updatedBy - 操作人（管理员）ID，可为空
 * @returns 写入条数
 */
export async function updateSettings(
  settings: UpdateSystemSettingsInput,
  updatedBy?: string,
): Promise<number> {
  const entries = Object.entries(settings).filter(([key]) => key.trim().length > 0);
  if (entries.length === 0) return 0;

  return db.transaction(async (tx) => {
    let affected = 0;
    for (const [key, value] of entries) {
      const [row] = await tx
        .insert(systemSettings)
        .values({ key, value, updatedBy: updatedBy ?? null })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: { value, updatedBy: updatedBy ?? null, updatedAt: new Date() },
        })
        .returning({ key: systemSettings.key });
      if (row) affected += 1;
    }
    return affected;
  });
}

/**
 * 按键读取单个参数（不存在返回 null）。
 *
 * @param key - 参数键
 * @returns 参数值或 null
 */
export async function getSetting(key: string): Promise<string | null> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1);
  return row?.value ?? null;
}
