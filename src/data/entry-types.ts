/**
 * 条目域公共类型（P2-02）。
 *
 * 单独成文件的原因：DAL（`entries.ts`）与守卫（`entry-guards.ts`）都要用领域错误与
 * 读模型类型，放在任一实现文件里都会形成 import 环。
 */
import "server-only";

/** 条目类别 */
export type EntryKind = "blacklist" | "whitelist";

/** 条目类型（白名单不接受 `adblock`，由路由层拦截） */
export type EntryType = "domain" | "wildcard" | "regex" | "adblock";

/** 条目来源 */
export type EntryOrigin = "user" | "source";

/** 墓碑保留期（APP §1.5 步骤 9：90 天） */
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** 条目读模型 */
export interface EntryRecord {
  entryId: string;
  policyId: string;
  kind: EntryKind;
  entryType: EntryType;
  /** 规范化后的值 */
  pattern: string;
  /** 客户端原始输入 */
  rawPattern: string;
  origin: EntryOrigin;
  sourceId: string | null;
  note: string | null;
  category: string | null;
  enabled: boolean;
  /** 软删时间（`null` 为活跃行） */
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** 冲突条目（黑白互斥时回给端侧定位） */
export interface EntryConflict {
  entryId: string;
  kind: EntryKind;
  pattern: string;
}

/** 领域错误码（由路由层映射到 `EC-*`） */
export type EntryDomainErrorCode =
  | "POLICY_NOT_FOUND"
  | "ARCHIVED"
  | "NOT_FOUND"
  | "DUPLICATE"
  | "CONFLICT"
  | "QUOTA_EXCEEDED"
  | "REVISION_CONFLICT"
  | "SOURCE_READONLY";

/** 领域错误 */
export class EntryDomainError extends Error {
  readonly code: EntryDomainErrorCode;
  readonly conflicts: EntryConflict[];

  constructor(code: EntryDomainErrorCode, message: string, conflicts: EntryConflict[] = []) {
    super(message);
    this.name = "EntryDomainError";
    this.code = code;
    this.conflicts = conflicts;
  }
}

/** 账号级额度用量（只计用户条目、只计活跃行） */
export interface QuotaUsage {
  blacklist: number;
  whitelist: number;
  total: number;
}

/** 列表排序锚（`updatedAt` 倒序 + `entryId` 倒序） */
export interface EntryCursor {
  updatedAt: Date;
  entryId: string;
}
