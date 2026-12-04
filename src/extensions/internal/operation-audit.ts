/**
 * 操作审计统一入口（管理面 `admin`、设备/账号通道 `app-device` / `app-account`）。
 *
 * 为什么不是静态 `import { recordAuditEvent } from "@/data/audit-logs"`：
 * 该模块在 `src/actions/*.test.ts` 中被大量 `mock.module` 局部替身
 * （只提供 `insertOperationLog`）。Bun 的具名导入在链接期校验导出是否存在，
 * 静态导入会让这些 action 测试抛
 * `SyntaxError: Export named 'recordAuditEvent' not found`。
 * 仓库既有范式（`src/lib/audit.ts`、`src/extensions/internal/rule-data/audit.ts`）
 * 因此统一用动态导入。
 */
import type { RecordAuditEventInput } from "@/data/audit-logs";

/**
 * 写入一条操作审计（`actorRole` 由调用方给出）。
 *
 * @param input - 与 `recordAuditEvent` 入参同构
 */
export async function writeOperationAudit(input: RecordAuditEventInput): Promise<void> {
  const { recordAuditEvent } = await import("@/data/audit-logs");
  await recordAuditEvent(input);
}
