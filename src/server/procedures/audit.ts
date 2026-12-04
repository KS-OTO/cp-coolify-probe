/**
 * Audit oRPC Procedure 实现（契约 §7.2.5）。
 *
 * 模式：`impl = implement(auditContract).$context<Context>()`（router 基座，无中间件）+ `proc = proc.use(authMiddleware).use(auditWriteMiddleware)`（叶子基座，#128）
 * 返回的 implementer 中，每个 contract procedure 键是 ProcedureImplementer，
 * 可 `.use(requirePermission(...)).handler(...)` 链式实现。
 *
 * 既有 DAL（src/data/audit-logs.ts）仅支持 userId 单条件分页，契约要求的
 * result/startDate/endDate/ip（登录）与 operationType/resource（操作）筛选
 * 在此 procedure 层用 drizzle 直接组合查询（避免修改 DAL）。
 */
import { implement } from "@orpc/server";

import type { SQL } from "drizzle-orm";

import type { Context } from "@/server/context";
import { auditContract } from "@/server/contracts/audit";
import { attachPermissionMeta } from "@/server/contracts/permissions";
import { errorFactories } from "@/server/errors";
import { authMiddleware, requirePermission } from "@/server/middlewares";

/** 分页参数归一化 */
function normalizePagination(input: { page?: number; pageSize?: number }) {
  return {
    page: input.page ?? 1,
    pageSize: input.pageSize ?? 20,
  };
}

/** 历史 CRUD 词表（保持筛选下拉兼容；库内实际类型经 distinctTypes 补充） */
const LEGACY_OPERATION_TYPES = ["CREATE", "UPDATE", "DELETE", "LOGIN", "LOGOUT", "REVOKE"];

/** 登录日志行 → 契约输出（Date → ISO 字符串；可空字段收敛） */
function toLoginLogOutput(log: {
  id: string;
  userId: string | null;
  email: string | null;
  ip: string | null;
  userAgent: string | null;
  result: string;
  failReason: string | null;
  createdAt: Date;
}) {
  return {
    id: log.id,
    userId: log.userId,
    email: log.email ?? "",
    ip: log.ip ?? "",
    userAgent: log.userAgent ?? "",
    result: log.result === "error" ? ("error" as const) : ("success" as const),
    failReason: log.failReason,
    createdAt: log.createdAt.toISOString(),
  };
}

/** 操作日志行 → 契约输出（词表原样透传，兼容历史 CRUD 行） */
function toOperationLogOutput(log: {
  id: string;
  userId: string | null;
  userName: string | null;
  operationType: string;
  targetResource: string | null;
  targetId: string | null;
  summary: string | null;
  ip: string | null;
  requestId: string | null;
  actorRole: string | null;
  status: string;
  errorCode: string | null;
  metadata: Record<string, unknown> | null;
  source: string;
  createdAt: Date;
}) {
  return {
    id: log.id,
    userId: log.userId ?? "",
    userName: log.userName ?? "",
    operationType: log.operationType,
    targetResource: log.targetResource,
    targetId: log.targetId,
    summary: log.summary,
    ip: log.ip ?? "",
    requestId: log.requestId,
    actorRole: log.actorRole,
    status: log.status === "error" ? ("error" as const) : ("success" as const),
    errorCode: log.errorCode,
    metadata: log.metadata,
    source: log.source,
    createdAt: log.createdAt.toISOString(),
  };
}

/** Audit 契约实现基座（注入 context + 认证中间件） */
/** 路由构建基座（**无中间件**——router 构建不得重复注入，#128 N+1 审计根治） */
const impl = implement(attachPermissionMeta(auditContract)).$context<Context>();
/** 叶子构建基座（中间件经此注入，每个叶子恰好一次） */
const proc = impl.use(authMiddleware);

/**
 * Audit 契约实现（各 procedure 按权限点叠加中间件）。
 */
export const audit = impl.router({
  loginLogs: proc.loginLogs.use(requirePermission()).handler(async ({ input }) => {
    const [{ db }, { loginLogs }, { and, desc, eq, gte, lte }] = await Promise.all([
      import("@/db"),
      import("@/db/schema/audit-logs"),
      import("drizzle-orm"),
    ]);
    const { page, pageSize } = normalizePagination(input);

    const conditions: SQL[] = [];
    if (input.userId) conditions.push(eq(loginLogs.userId, input.userId));
    if (input.result) conditions.push(eq(loginLogs.result, input.result));
    if (input.startDate) conditions.push(gte(loginLogs.createdAt, new Date(input.startDate)));
    if (input.endDate) conditions.push(lte(loginLogs.createdAt, new Date(input.endDate)));
    if (input.ip) conditions.push(eq(loginLogs.ip, input.ip));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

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

    // 契约输出为 `{ items, total, page, pageSize }`（与 users 域统一分页形状）。
    return {
      items: items.map(toLoginLogOutput),
      total,
      page,
      pageSize,
    };
  }),

  operationLogs: proc.operationLogs.use(requirePermission()).handler(async ({ input }) => {
    const [{ db }, { operationLogs }, { and, desc, eq, gte, lte }] = await Promise.all([
      import("@/db"),
      import("@/db/schema/audit-logs"),
      import("drizzle-orm"),
    ]);
    const { page, pageSize } = normalizePagination(input);

    const conditions: SQL[] = [];
    if (input.operationType) conditions.push(eq(operationLogs.operationType, input.operationType));
    if (input.userId) conditions.push(eq(operationLogs.userId, input.userId));
    if (input.startDate) conditions.push(gte(operationLogs.createdAt, new Date(input.startDate)));
    if (input.endDate) conditions.push(lte(operationLogs.createdAt, new Date(input.endDate)));
    if (input.resource) conditions.push(eq(operationLogs.targetResource, input.resource));
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [items, total, distinctRows] = await Promise.all([
      db
        .select()
        .from(operationLogs)
        .where(where)
        .orderBy(desc(operationLogs.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.$count(operationLogs, where),
      // 词表下拉数据源：全量 distinct（不受当前筛选影响，避免选项自我收敛）
      db.selectDistinct({ operationType: operationLogs.operationType }).from(operationLogs),
    ]);

    const distinctTypes = [
      ...new Set([
        ...LEGACY_OPERATION_TYPES,
        ...distinctRows
          .map((row) => row.operationType)
          .filter((value): value is string => typeof value === "string" && value.length > 0),
      ]),
    ].toSorted((a, b) => a.localeCompare(b));

    // 契约输出为 `{ items, total, page, pageSize, distinctTypes }`（与 users 域统一分页形状）。
    return {
      items: items.map(toOperationLogOutput),
      total,
      page,
      pageSize,
      distinctTypes,
    };
  }),

  get: proc.get.use(requirePermission()).handler(async ({ input }) => {
    const [{ db }, { loginLogs, operationLogs }, { eq }] = await Promise.all([
      import("@/db"),
      import("@/db/schema/audit-logs"),
      import("drizzle-orm"),
    ]);
    // 先查登录日志，再查操作日志；都不存在 → 404 模糊（与列表页筛选口径一致）
    const [loginRow] = await db.select().from(loginLogs).where(eq(loginLogs.id, input.id)).limit(1);
    if (loginRow) {
      const out = toLoginLogOutput(loginRow);
      return {
        id: out.id,
        type: "login" as const,
        userId: out.userId,
        userName: null,
        email: out.email,
        ip: out.ip,
        userAgent: out.userAgent,
        result: out.result,
        failReason: out.failReason,
        operationType: null,
        targetResource: null,
        targetId: null,
        summary: null,
        createdAt: out.createdAt,
      };
    }
    const [opRow] = await db
      .select()
      .from(operationLogs)
      .where(eq(operationLogs.id, input.id))
      .limit(1);
    if (opRow) {
      const out = toOperationLogOutput(opRow);
      return {
        id: out.id,
        type: "operation" as const,
        userId: out.userId,
        userName: out.userName,
        email: null,
        ip: out.ip,
        userAgent: null,
        result: null,
        failReason: null,
        operationType: out.operationType,
        targetResource: out.targetResource,
        targetId: out.targetId,
        summary: out.summary,
        createdAt: out.createdAt,
      };
    }
    throw new errorFactories.NOT_FOUND({ message: "审计日志不存在" });
  }),
});
