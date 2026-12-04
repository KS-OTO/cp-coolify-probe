/**
 * 规则数据审计（issue #110 §5.3）。
 *
 * App 端凭 JWT 鉴权（无 better-auth 会话）——绕开 recordAudit 的
 * session 依赖，直接落 operation_logs；Admin 端复用 recordAudit。
 * 敏感信息红线：不落 JWT、签名 URL 全串、文件内容（仅 id/size/sha256 摘要）。
 */
import { resolveClientIp } from "@/lib/net/client-ip";
import { resolveRequestId } from "@/lib/request-context";

import { extractBearerToken } from "./app-auth";

/** 审计入参 */
export interface RuleDataAuditInput {
  /** 操作（upload/overwrite/remove/download） */
  action: string;
  /** 归属用户 id（本地 users.id） */
  userId: string;
  /** 文件记录 id */
  fileId?: string;
  /** 文件名 */
  fileName?: string;
  /** 设备标识 */
  deviceId?: string | null;
  /** 请求头（提取 ip 与 Bearer 归因，不落 token 本体） */
  headers: Headers;
}

/** 写规则数据审计（失败静默，对齐模板 recordAudit 容错语义） */
export async function recordRuleDataAudit(input: RuleDataAuditInput): Promise<void> {
  try {
    const hdrs = input.headers;
    const ip = resolveClientIp(hdrs) ?? undefined;
    const requestId = resolveRequestId(hdrs);
    const { insertOperationLog } = await import("@/data/audit-logs");
    await insertOperationLog({
      userId: input.userId,
      userName: input.userId,
      operationType: `rule-data.${input.action}`,
      targetResource: "rule-file",
      targetId: input.fileId,
      summary: [
        `规则文件 ${input.action}`,
        input.fileName ? `name=${input.fileName}` : null,
        input.deviceId ? `device=${input.deviceId}` : null,
      ]
        .filter(Boolean)
        .join("，"),
      ip,
      requestId,
    });
  } catch {
    // 审计失败不阻断业务（与模板 recordAudit 一致）
  }
}

/** 从请求头提取 Bearer（转发给 adapter；独立导出便于 handler 组装） */
export function bearerFromHeaders(headers: Headers): string | null {
  return extractBearerToken(headers.get("authorization"));
}
