/**
 * APP 鉴权审计：成功/失败落 `login_logs`；失败按 IP 10s 内最多 5 条。
 */
import "server-only";

/** 审计事件（稳定码；不含 token 片段） */
export interface AppAuthAuditEvent {
  outcome: "success" | "error";
  code: string;
  userId?: string;
  deviceId?: string | null;
}

/** 审计写入器 */
export type AppAuthAuditSink = (event: AppAuthAuditEvent) => Promise<void>;

/** 审计上下文（请求元数据） */
export interface AppAuthAuditContext {
  clientIp?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

/** 失败审计采样：同一 IP 10s 内最多 5 条 */
const FAILURE_AUDIT_WINDOW_MS = 10_000;
const FAILURE_AUDIT_MAX_ROWS = 5;
const MAX_FAILURE_AUDIT_BUCKETS = 5_000;
const failureAuditBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneFailureAuditBuckets(now: number): void {
  for (const [key, bucket] of failureAuditBuckets) {
    if (bucket.resetAt <= now) failureAuditBuckets.delete(key);
  }
}

function shouldAuditFailure(clientIp: string | null | undefined): boolean {
  const key = clientIp ?? "unknown";
  const now = Date.now();
  const bucket = failureAuditBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (failureAuditBuckets.size >= MAX_FAILURE_AUDIT_BUCKETS) pruneFailureAuditBuckets(now);
    failureAuditBuckets.set(key, { count: 1, resetAt: now + FAILURE_AUDIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= FAILURE_AUDIT_MAX_ROWS) return false;
  bucket.count += 1;
  return true;
}

/**
 * 默认审计：`login_logs` 一行/调用；失败计数不阻断。
 *
 * @param deps - 请求元数据（IP/UA/requestId）
 * @returns 审计写入器
 */
export function createDefaultAuditSink(deps: AppAuthAuditContext): AppAuthAuditSink {
  return async (event) => {
    if (event.outcome === "error" && !shouldAuditFailure(deps.clientIp)) return;
    const { insertLoginLog, observeAuditWriteFailure } = await import("@/data/audit-logs");
    try {
      await insertLoginLog({
        userId: event.userId,
        ip: deps.clientIp ?? undefined,
        userAgent: deps.userAgent ?? undefined,
        requestId: deps.requestId ?? undefined,
        result: event.outcome,
        ...(event.outcome === "error" ? { failReason: event.code } : {}),
      });
    } catch (error) {
      observeAuditWriteFailure(`app-auth-audit:${event.code}`, error);
    }
  };
}
