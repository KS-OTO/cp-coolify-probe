/**
 * 审计日志数据访问层
 *
 * - 提供登录日志和操作日志的查询与写入
 * - 日志为只写不可修改，仅提供只读接口
 * - `AUDIT_OPERATION`：操作类型常量集中（A-20/P1-8；oRPC middleware、
 *   databaseHooks、Server Action/W7 重置路径统一 import，杜绝字面量漂移）
 * - `observeAuditWriteFailure`：审计写入失败计数（A-63；写失败不阻断业务，
 *   但必须可观测——计数暴露给健康面/巡检，静默 catch 即取证盲区）
 *
 * @remarks
 * - 所有函数仅限服务端调用
 */
import "server-only";
import { desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { loginLogs, operationLogs, type LoginLog, type OperationLog } from "@/db/schema/audit-logs";

/**
 * 审计操作类型常量（operation_logs.operation_type 唯一字典）。
 *
 * 命名规约 `<资源>.<动作>`；值一旦上线即为契约（W8 错误码/审计快照断言、
 * 管理端筛选、月度一致性抽查共用），只增不改。
 */
export const AUDIT_OPERATION = {
  // ── 用户域 ──
  USER_UPDATE: "user.update",
  USER_CHANGE_PASSWORD: "user.change-password",
  /** 管理员重置密码（W7 action 路径；原生端点已关闭，见 A-17/A-18） */
  USER_RESET_PASSWORD: "user.reset-password",
  /** 管理员重置两步验证（删除 TOTP/恢复码并吊销会话） */
  USER_RESET_TWO_FACTOR: "user.reset-two-factor",
  /** 管理员改邮箱（W7 action 路径独立类型，与 user.update 区分便于合规筛选） */
  USER_CHANGE_EMAIL: "user.change-email",
  // ── 组织域（A-20：官方插件端点写经 databaseHooks 落审计）──
  ORGANIZATION_CREATE: "organization.create",
  ORGANIZATION_UPDATE: "organization.update",
  ORGANIZATION_DELETE: "organization.delete",
  MEMBER_CREATE: "member.create",
  MEMBER_UPDATE: "member.update",
  MEMBER_DELETE: "member.delete",
  INVITATION_CREATE: "invitation.create",
  INVITATION_UPDATE: "invitation.update",
  INVITATION_DELETE: "invitation.delete",
  // ── API Key 域（插件端点写；W4 管理面另有 oRPC 审计）──
  APIKEY_CREATE: "apikey.create",
  APIKEY_UPDATE: "apikey.update",
  APIKEY_DELETE: "apikey.delete",
} as const;

/** 操作类型字典值联合 */
export type AuditOperationType = (typeof AUDIT_OPERATION)[keyof typeof AUDIT_OPERATION];

/**
 * 审计写入来源词表（operation_logs.source / login_logs.source）。
 *
 * 值一旦上线即为契约（管理端筛选/合规抽查共用），只增不改；
 * `legacy` 为历史直写路径（Server Action `recordAudit`、迁移前数据）的缺省值。
 */
export const AUDIT_SOURCE = {
  /** better-auth 钩子（user.update / password / login） */
  AUTH_HOOK: "auth-hook",
  /** 官方插件 organizationHooks */
  PLUGIN_HOOK: "plugin-hook",
  /** oRPC 写审计中间件 */
  ORPC: "orpc",
  /** 历史直写或未标注来源 */
  LEGACY: "legacy",
} as const;

/** 审计写入来源联合 */
export type AuditLogSource = (typeof AUDIT_SOURCE)[keyof typeof AUDIT_SOURCE];

/** 审计结果状态词表（operation_logs.status） */
export const AUDIT_STATUS = {
  SUCCESS: "success",
  ERROR: "error",
} as const;

/** 审计结果状态联合 */
export type AuditStatus = (typeof AUDIT_STATUS)[keyof typeof AUDIT_STATUS];

/** 词表长度上限（与契约 operationType 筛选 1..64 对齐） */
const AUDIT_ACTION_MAX_LENGTH = 64;

/** 合规词表：`<resource>.<action>`（小写 + 连字符） */
const AUDIT_ACTION_PATTERN = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;

/** 历史 CRUD 动词 → 新词表动作（兼容旧调用方，禁止再新增旧值） */
const LEGACY_ACTION_MAP: Record<string, string> = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LOGIN: "login",
  LOGOUT: "logout",
  REVOKE: "revoke",
};

/** 资源前缀归一（非字母数字折叠为连字符） */
function normalizeResource(resource: string | undefined): string {
  const normalized = (resource ?? "legacy")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normalized || "legacy";
}

/**
 * 归一操作类型到 `<resource>.<action>` 词表。
 *
 * 已是合规章形（`user.update` / `content.create`）原样返回；历史 CRUD 大写动词
 * 结合资源前缀折叠（`CREATE` + `users` → `users.create`）；其余异常值落
 * `legacy.unknown`——审计必须可写，词表失范不得造成写入失败。
 *
 * @param action - 待归一动作（新词表或历史 CRUD）
 * @param resource - 目标资源（旧动词折叠前缀；缺省 legacy）
 * @returns 合规且 ≤64 字符的操作类型
 */
export function normalizeAuditAction(action: string, resource?: string): string {
  const trimmed = typeof action === "string" ? action.trim() : "";
  if (AUDIT_ACTION_PATTERN.test(trimmed)) {
    return trimmed.slice(0, AUDIT_ACTION_MAX_LENGTH);
  }
  const verb = LEGACY_ACTION_MAP[trimmed.toUpperCase()] ?? "unknown";
  return `${normalizeResource(resource)}.${verb}`.slice(0, AUDIT_ACTION_MAX_LENGTH);
}

/** 审计写入失败计数槽位（globalThis：dev realm 重求值下仍可跨请求累计） */
/** globalThis 失败计数槽（typeof 交叉收窄；避免 unknown 断言） */
const auditFailureSlot = globalThis as typeof globalThis & {
  __auditWriteFailureCount?: number;
};

/**
 * 观测一次审计写入失败（A-63）。
 *
 * 调用点：全部 `catch {}` 审计旁路——失败绝不阻断认证主流程，
 * 但必须计数 + 告警日志，否则「审计可用性」不可观测（05-security §7.4）。
 *
 * @param context - 失败场景标识（如 "login-log" / "operation-log:invitation.create"）
 * @param error - 原始异常
 */
export function observeAuditWriteFailure(context: string, error: unknown): void {
  auditFailureSlot.__auditWriteFailureCount = (auditFailureSlot.__auditWriteFailureCount ?? 0) + 1;
  // nosemgrep: javascript.lang.security.audit.unsafe-formatstring.unsafe-formatstring -- 单个模板串，无额外占位符注入
  console.error(`[audit] 审计写入失败（${context}；不阻断业务，计数 +1）:`, error);
}

/** 当前审计写入失败累计数（健康面/巡检消费；只增） */
export function getAuditWriteFailureCount(): number {
  return auditFailureSlot.__auditWriteFailureCount ?? 0;
}

/** 重置失败计数（仅测试辅助） */
export function resetAuditWriteFailureCount(): void {
  auditFailureSlot.__auditWriteFailureCount = 0;
}

/** 登录日志 DTO */
export type { LoginLog as LoginLogDTO };

/** 操作日志 DTO */
export type { OperationLog as OperationLogDTO };

/** 登录日志写入入参 */
export interface InsertLoginLogInput {
  userId?: string | undefined;
  email?: string | undefined;
  ip?: string | undefined;
  userAgent?: string | undefined;
  result: string;
  failReason?: string | undefined;
  /** 请求关联 ID（UUID；缺省 null） */
  requestId?: string | undefined;
  /** 写入来源（缺省 legacy） */
  source?: string | undefined;
}

/** 操作日志写入入参 */
export interface InsertOperationLogInput {
  userId?: string | undefined;
  userName?: string | undefined;
  operationType: string;
  targetResource?: string | undefined;
  targetId?: string | undefined;
  summary?: string | undefined;
  ip?: string | undefined;
  /** 请求关联 ID（UUID；缺省 null） */
  requestId?: string | undefined;
  /** 操作者角色快照（缺省 null） */
  actorRole?: string | undefined;
  /** 结果状态（缺省 success） */
  status?: string | undefined;
  /** 失败错误码（成功缺省 null） */
  errorCode?: string | undefined;
  /** 扩展元信息（JSONB；缺省 null） */
  metadata?: Record<string, unknown> | undefined;
  /** 写入来源（缺省 legacy） */
  source?: string | undefined;
}

/**
 * 单一写入器入参：语义化审计事件（词表/来源/请求关联统一在此收敛）。
 *
 * 与 {@link InsertOperationLogInput} 的差别：`action` 走合规词表归一，
 * `resource` 缺省由动作前缀推导，`status`/`source` 有确定缺省值。
 */
export interface RecordAuditEventInput {
  /** 操作类型（`<resource>.<action>`；历史 CRUD 自动折叠） */
  action: string;
  /** 目标资源（缺省取动作前缀） */
  resource?: string | undefined;
  targetId?: string | undefined;
  summary?: string | undefined;
  userId?: string | undefined;
  userName?: string | undefined;
  actorRole?: string | undefined;
  ip?: string | undefined;
  requestId?: string | undefined;
  status?: AuditStatus | undefined;
  errorCode?: string | undefined;
  metadata?: Record<string, unknown> | undefined;
  source?: AuditLogSource | undefined;
}

/**
 * 写入登录日志（只写，不可修改）
 *
 * @param input - 登录结果信息
 */
export async function insertLoginLog(input: InsertLoginLogInput): Promise<void> {
  const id = (await import("nanoid")).nanoid(21);
  await db.insert(loginLogs).values({
    id,
    userId: input.userId ?? null,
    email: input.email ?? null,
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
    result: input.result,
    failReason: input.failReason ?? null,
    requestId: input.requestId ?? null,
    source: input.source ?? AUDIT_SOURCE.LEGACY,
    createdAt: new Date(),
  });
}

/**
 * 写入操作日志（只写，不可修改）
 *
 * 底层落库函数；业务调用方应优先使用 {@link recordAuditEvent}（词表归一 +
 * 失败观测），仅在需要完全控制原始列值时直调。
 *
 * @param input - 操作信息
 */
// oxlint-disable-next-line complexity -- 列组装映射（单一写入器底层）
export async function insertOperationLog(input: InsertOperationLogInput): Promise<void> {
  const id = (await import("nanoid")).nanoid(21);
  await db.insert(operationLogs).values({
    id,
    userId: input.userId ?? null,
    userName: input.userName ?? null,
    operationType: input.operationType,
    targetResource: input.targetResource ?? null,
    targetId: input.targetId ?? null,
    summary: input.summary ?? null,
    ip: input.ip ?? null,
    requestId: input.requestId ?? null,
    actorRole: input.actorRole ?? null,
    status: input.status ?? AUDIT_STATUS.SUCCESS,
    errorCode: input.errorCode ?? null,
    metadata: input.metadata ?? null,
    source: input.source ?? AUDIT_SOURCE.LEGACY,
    createdAt: new Date(),
  });
}

/**
 * 单一写入器：写入一条操作审计事件（词表归一 + 失败可观测）。
 *
 * 所有新写入路径（auth 钩子 / 插件钩子 / oRPC 中间件）必须经此函数，避免
 * 词表漂移与「部分路径静默失败」。写入失败仅计数 + 告警（{@link
 * observeAuditWriteFailure}），绝不抛出——审计旁路不得阻断业务。
 *
 * @param input - 语义化审计事件
 */
export async function recordAuditEvent(input: RecordAuditEventInput): Promise<void> {
  const operationType = normalizeAuditAction(input.action, input.resource);
  try {
    await insertOperationLog({
      userId: input.userId,
      userName: input.userName,
      operationType,
      targetResource: input.resource ?? operationType.split(".")[0],
      targetId: input.targetId,
      summary: input.summary,
      ip: input.ip,
      requestId: input.requestId,
      actorRole: input.actorRole,
      status: input.status ?? AUDIT_STATUS.SUCCESS,
      errorCode: input.errorCode,
      metadata: input.metadata,
      source: input.source ?? AUDIT_SOURCE.LEGACY,
    });
  } catch (error) {
    observeAuditWriteFailure(`operation-log:${operationType}`, error);
  }
}

export interface PaginationParams {
  page: number;
  pageSize: number;
  userId: string | undefined;
}

/** 分页返回 */
export interface PaginatedResult<T> {
  items: T[];
  total: number;
}

/**
 * 查询登录日志分页列表
 *
 * @param params - 分页参数，可选按 userId 筛选
 * @returns 分页结果
 */
export async function listLoginLogs(params: PaginationParams): Promise<PaginatedResult<LoginLog>> {
  const { page, pageSize, userId } = params;

  const where = userId ? eq(loginLogs.userId, userId) : undefined;

  const [items, total] = await Promise.all([
    db
      .select()
      .from(loginLogs)
      .where(where)
      .orderBy(desc(loginLogs.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.$count(loginLogs, where),
  ]);

  return { items, total };
}

/**
 * 查询操作日志分页列表
 *
 * @param params - 分页参数，可选按 userId 筛选
 * @returns 分页结果
 */
export async function listOperationLogs(
  params: PaginationParams,
): Promise<PaginatedResult<OperationLog>> {
  const { page, pageSize, userId } = params;

  const where = userId ? eq(operationLogs.userId, userId) : undefined;

  const [items, total] = await Promise.all([
    db
      .select()
      .from(operationLogs)
      .where(where)
      .orderBy(desc(operationLogs.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.$count(operationLogs, where),
  ]);

  return { items, total };
}
