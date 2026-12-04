import { and, asc, desc, eq, sql } from "drizzle-orm";

import type { Database, DatabaseTransaction } from "@/db";
import { ruleFiles, users } from "@/db/schema";
import { CursorError, type CursorPayload } from "@/lib/contract/cursor";
import { decodeCursor, encodeCursor } from "@/lib/cursor";
/**
 * 规则数据持久化端口的真实实现（drizzle + PostgreSQL，issue #110）。
 *
 * 事务语义：
 * - `runInQuotaLock`：事务内锁 users 行（FOR UPDATE）→ 计数 → 回调
 *   （同一用户的并发写在此串行化，需求 §5.2 配额绕过防线）
 * - 列表为 keyset 分页（updated_at desc + id tiebreak），cursor 为 AES-256-GCM
 *   加密的不透明串（契约 C-05）；不可解密 → `CURSOR_INVALID` → `422 EC-55`
 */
import { numberValue } from "@/lib/number";

import type { AdminRuleFileRow, RuleDataQuotaOps, RuleDataStore, RuleFileRow } from "./service";
import { RuleDataError, toRuleFile } from "./service";

/** 原始行（DB 列，Date 形态）→ 领域行 */
function toDomain(row: typeof ruleFiles.$inferSelect): RuleFileRow {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    objectKey: row.objectKey,
    version: row.version,
    sizeBytes: row.sizeBytes,
    lineCount: row.lineCount,
    sha256: row.sha256,
    lastDeviceId: row.lastDeviceId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** 领域行 → Admin DTO（不含 objectKey，防桶内结构泄漏） */
function toAdminRow(row: RuleFileRow, userEmail: string | null): AdminRuleFileRow {
  const dto = toRuleFile(row);
  return {
    id: dto.id,
    userId: dto.userId,
    name: dto.name,
    version: dto.version,
    sizeBytes: dto.sizeBytes,
    lineCount: dto.lineCount,
    sha256: dto.sha256,
    lastDeviceId: dto.lastDeviceId,
    createdAtIso: dto.createdAtIso,
    updatedAtIso: dto.updatedAtIso,
    userEmail,
  };
}

/**
 * cursor 解码（不透明串 → `{at,id}`）。
 *
 * @param cursor - 端侧回传的游标
 * @returns 排序键；未传游标返回 `null`
 * @throws {RuleDataError} 游标不可解密（篡改/截断/密钥轮换）或载荷形状非法
 */
function parseCursor(cursor: string | null): { at: Date; id: string } | null {
  if (!cursor) return null;
  const payload = decodeOrThrow(cursor);
  const at = typeof payload.at === "string" ? new Date(payload.at) : null;
  const id = typeof payload.id === "string" ? payload.id : "";
  if (at === null || Number.isNaN(at.getTime()) || id === "") {
    throw new RuleDataError("CURSOR_INVALID", "分页游标不可用（载荷非法）");
  }
  return { at, id };
}

/**
 * 解码游标并把密码学失败统一成领域错误。
 *
 * @param cursor - 端侧回传的游标
 * @returns 载荷
 */
function decodeOrThrow(cursor: string): CursorPayload {
  try {
    return decodeCursor(cursor);
  } catch (error) {
    if (error instanceof CursorError) {
      throw new RuleDataError("CURSOR_INVALID", "分页游标不可用（已过期或被篡改）");
    }
    throw error;
  }
}

/**
 * 编码下一页游标。
 *
 * @param row - 当前页最后一行
 * @returns 不透明游标
 */
function nextCursorOf(row: RuleFileRow): string {
  return encodeCursor({ v: 1, at: row.updatedAt.toISOString(), id: row.id });
}

/** 插入文件行 */
function insertFile(db: Database | DatabaseTransaction) {
  return async (row: RuleFileRow): Promise<void> => {
    await db.insert(ruleFiles).values({
      id: row.id,
      userId: row.userId,
      name: row.name,
      objectKey: row.objectKey,
      version: row.version,
      sizeBytes: row.sizeBytes,
      lineCount: row.lineCount,
      sha256: row.sha256,
      lastDeviceId: row.lastDeviceId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  };
}

/** 删除行 */
function removeFile(db: Database) {
  return async (id: string): Promise<void> => {
    await db.delete(ruleFiles).where(eq(ruleFiles.id, id));
  };
}

/** 读侧方法（keyset 分页/统计/查询） */
function createRuleDataQueries(db: Database) {
  return {
    countByUser: async (userId: string): Promise<number> => {
      const rows = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(ruleFiles)
        .where(eq(ruleFiles.userId, userId));
      return rows[0]?.n ?? 0;
    },

    findByName: async (userId: string, name: string): Promise<RuleFileRow | null> => {
      const rows = await db
        .select()
        .from(ruleFiles)
        .where(and(eq(ruleFiles.userId, userId), eq(ruleFiles.name, name)))
        .limit(1);
      return rows[0] ? toDomain(rows[0]) : null;
    },

    findById: async (id: string): Promise<RuleFileRow | null> => {
      const rows = await db.select().from(ruleFiles).where(eq(ruleFiles.id, id)).limit(1);
      return rows[0] ? toDomain(rows[0]) : null;
    },

    listByUser: async (
      userId: string,
      cursor: string | null,
      limit: number,
    ): Promise<{ items: RuleFileRow[]; nextCursor: string | null }> => {
      const c = parseCursor(cursor);
      const where = c
        ? and(
            eq(ruleFiles.userId, userId),
            sql`(${ruleFiles.updatedAt}, ${ruleFiles.id}) < (${c.at}, ${c.id})`,
          )
        : eq(ruleFiles.userId, userId);
      const rows = await db
        .select()
        .from(ruleFiles)
        .where(where)
        .orderBy(desc(ruleFiles.updatedAt), asc(ruleFiles.id))
        .limit(limit + 1);
      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const last = page[page.length - 1];
      return {
        items: page.map(toDomain),
        nextCursor: hasMore && last ? nextCursorOf(last) : null,
      };
    },

    adminStats: adminStats(db),

    adminList: adminList(db),
  };
}

/** Admin 统计 */
function adminStats(db: Database) {
  return async (): Promise<{ files: number; users: number; totalBytes: number }> => {
    const rows = await db
      .select({
        files: sql<number>`count(*)::int`,
        users: sql<number>`count(distinct ${ruleFiles.userId})::int`,
        totalBytes: sql<number>`coalesce(sum(${ruleFiles.sizeBytes}), 0)::bigint`,
      })
      .from(ruleFiles);
    const row = rows[0];
    return {
      files: row?.files ?? 0,
      users: row?.users ?? 0,
      totalBytes: numberValue(row?.totalBytes ?? 0),
    };
  };
}

/** Admin 列表（全用户，keyset 分页 + 归属过滤） */
function adminList(db: Database) {
  return async (params: {
    userId?: string | undefined;
    cursor: string | null;
    limit: number;
  }): Promise<{ items: AdminRuleFileRow[]; nextCursor: string | null }> => {
    const c = parseCursor(params.cursor);
    const filters = [
      params.userId ? eq(ruleFiles.userId, params.userId) : undefined,
      c ? sql`(${ruleFiles.updatedAt}, ${ruleFiles.id}) < (${c.at}, ${c.id})` : undefined,
    ].filter((f) => f !== undefined);
    const where = filters.length > 0 ? and(...filters) : undefined;
    const rows = await db
      .select({ file: ruleFiles, userEmail: users.email })
      .from(ruleFiles)
      .innerJoin(users, eq(users.id, ruleFiles.userId))
      .where(where)
      .orderBy(desc(ruleFiles.updatedAt), asc(ruleFiles.id))
      .limit(params.limit + 1);
    const hasMore = rows.length > params.limit;
    const page = hasMore ? rows.slice(0, params.limit) : rows;
    const last = page[page.length - 1]?.file;
    return {
      items: page.map((r) => toAdminRow(toDomain(r.file), r.userEmail)),
      nextCursor: hasMore && last ? nextCursorOf(last) : null,
    };
  };
}

/** 配额锁：事务内锁 users 行 → 计数 → 同事务操作（同一用户串行化） */
function runInQuotaLock(db: Database) {
  return async <T>(
    userId: string,
    fn: (count: number, ops: RuleDataQuotaOps) => Promise<T>,
  ): Promise<T> =>
    db.transaction(async (tx: DatabaseTransaction) => {
      await tx.select().from(users).where(eq(users.id, userId)).for("update").limit(1);
      const rows = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(ruleFiles)
        .where(eq(ruleFiles.userId, userId));
      const ops: RuleDataQuotaOps = {
        findByName: async (name: string): Promise<RuleFileRow | null> => {
          const found = await tx
            .select()
            .from(ruleFiles)
            .where(and(eq(ruleFiles.userId, userId), eq(ruleFiles.name, name)))
            .limit(1);
          return found[0] ? toDomain(found[0]) : null;
        },
        insert: insertFile(tx),
      };
      return fn(rows[0]?.n ?? 0, ops);
    });
}

/** 写侧方法（插入/覆盖/删除/配额锁） */
function createRuleDataMutations(db: Database) {
  return {
    insert: insertFile(db),
    remove: removeFile(db),
    runInQuotaLock: runInQuotaLock(db),
  };
}

/**
 * 创建 drizzle 版规则数据 store。
 *
 * @param db - drizzle 数据库实例（传 @/db 的 db；测试用 fake store 替代本实现）
 */
export function createDrizzleRuleDataStore(db: Database): RuleDataStore {
  return {
    ...createRuleDataQueries(db),
    ...createRuleDataMutations(db),
  };
}
