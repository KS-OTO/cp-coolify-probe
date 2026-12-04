/**
 * 系统设置分组持久化（Server-only 内部助手）。
 *
 * 从系统设置 Server Action 文件拆出：分组写入 + 分组审计 + 错误映射。
 * 既服务于系统设置页的站点/安全写入，也服务于站点 logo 的即时落库。
 */
import "server-only";
import { headers } from "next/headers";

import { writeOperationAudit } from "@/extensions/internal/operation-audit";
import { serverClient } from "@/lib/api/orpc.server";
import { getCachedSession } from "@/lib/auth/cached-session";
import { getUserRole } from "@/lib/auth/session-user";
import { resolveClientIp } from "@/lib/utils/ip";

import { toActionResult, type ActionResult } from "./action-result";

/** 设置分组标识（同时作为审计 metadata.group） */
export type SystemSettingsGroup = "site" | "security";

/** 审计操作类型（与 procedure 审计词表一致：PATCH /system/settings → system.update） */
const AUDIT_ACTION = "system.update";

/** 审计目标资源（与 procedure 审计一致） */
const AUDIT_RESOURCE = "system";

/**
 * 记录分组写审计（procedure 审计中间件不感知 `group`，此处补一条带分组元数据的行）。
 *
 * 审计失败不阻断保存（与 `recordAudit` 同约定），但计数告警保留取证线索。
 *
 * @param group - 本次写入的设置分组
 */
async function recordGroupAudit(group: SystemSettingsGroup): Promise<void> {
  try {
    const session = await getCachedSession();
    const user = session?.user;
    await writeOperationAudit({
      action: AUDIT_ACTION,
      resource: AUDIT_RESOURCE,
      targetId: group,
      summary: `更新系统设置（${group}）`,
      userId: user?.id,
      userName: user?.name,
      actorRole: getUserRole(user),
      ip: resolveClientIp(await headers()) ?? undefined,
      status: "success",
      metadata: { group },
    });
  } catch (e) {
    // 静态具名导入会在 `src/actions/*.test.ts` 的 mock.module 下链接失败
    // （audit-logs 替身只提供 insertOperationLog/recordAuditEvent，见 operation-audit.ts）
    const { observeAuditWriteFailure } = await import("@/data/audit-logs");
    observeAuditWriteFailure(`system-settings:group-audit:${group}`, e);
  }
}

/**
 * 写入一组设置（薄壳：serverClient.system.settings.update + 分组审计）。
 *
 * @param group - 设置分组（审计元数据）
 * @param settings - 本组键值表（已扁平化）
 * @returns 成功返回 `{ ok: true }`；失败返回错误 ActionResult（不携带 data）
 */
export async function persistGroup(
  group: SystemSettingsGroup,
  settings: Record<string, string>,
): Promise<ActionResult<never>> {
  try {
    await serverClient.system.settings.update({ settings });
    await recordGroupAudit(group);
    return { ok: true };
  } catch (e) {
    return toActionResult(e, "保存失败");
  }
}
