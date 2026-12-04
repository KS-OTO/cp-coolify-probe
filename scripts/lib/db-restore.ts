/**
 * 备份文件导入的执行计划落地（`scripts/db-import.ts` 专用）。
 *
 * 与导出渲染（`db-dump.ts`）分离，避免单个模块同时承担 SQL 生成与
 * 事务内重试编排；本模块仍可脱离数据库单测（执行器为最小接口）。
 */
import { quoteIdent, type ImportPlan } from "./db-dump";

/** 事务内的原生 SQL 执行器（`postgres` 的 `unsafe`，测试可替身） */
export interface StatementExecutor {
  /** 执行一条不带绑定参数的原生 SQL */
  unsafe(query: string): Promise<unknown>;
}

/** PG 外键违反（`foreign_key_violation`）的 SQLSTATE */
const FK_VIOLATION = "23503";

/**
 * 是否为外键违反（行级顺序可修的那类错误）。
 *
 * @param error - 语句抛出的错误
 * @returns 是外键违反则为 true
 */
function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === FK_VIOLATION
  );
}

/**
 * 清空计划涉及的表（单条 `TRUNCATE`，子表在前 + `CASCADE`）。
 *
 * @param executor - 事务内执行器
 * @param tables - 拓扑序表名（反序后即子表在前）
 */
async function truncateTables(
  executor: StatementExecutor,
  tables: readonly string[],
): Promise<void> {
  if (tables.length === 0) return;
  const list = [...tables].toReversed().map(quoteIdent).join(", ");
  await executor.unsafe(`TRUNCATE TABLE ${list} CASCADE`);
}

/**
 * 单语句尝试：外键未满足时回滚到保存点并返回 false，其它错误照常抛出。
 *
 * @remarks 事务内任一语句报错都会让整单变成 aborted 状态，故每次尝试都要
 * `SAVEPOINT` 包裹；成功路径只多两次往返，失败路径才付重试成本。
 * @param executor - 事务内执行器
 * @param statement - INSERT 语句
 * @returns 写入成功为 true，外键暂不满足为 false
 */
async function tryInsert(executor: StatementExecutor, statement: string): Promise<boolean> {
  await executor.unsafe("SAVEPOINT import_attempt");
  try {
    await executor.unsafe(statement);
    await executor.unsafe("RELEASE SAVEPOINT import_attempt");
    return true;
  } catch (error) {
    await executor.unsafe("ROLLBACK TO SAVEPOINT import_attempt");
    if (isForeignKeyViolation(error)) return false;
    throw error;
  }
}

/**
 * 逐轮写入：外键暂不满足的行留到下一轮（自引用 `organizations.parent_id`、
 * 互引外键环）。某轮零进展即判定失败，由调用方事务整体回滚。
 *
 * @param executor - 事务内执行器
 * @param statements - 拓扑序 INSERT 语句
 * @returns 成功写入的语句数
 */
async function insertAll(
  executor: StatementExecutor,
  statements: readonly string[],
): Promise<number> {
  let pending = [...statements];
  let inserted = 0;
  while (pending.length > 0) {
    const deferred: string[] = [];
    for (const statement of pending) {
      if (await tryInsert(executor, statement)) inserted += 1;
      else deferred.push(statement);
    }
    if (deferred.length === pending.length) {
      const first = deferred[0] ?? "";
      throw new Error(
        `导入失败：${deferred.length} 条 INSERT 无法满足外键（首条：${first.slice(0, 200)}）`,
      );
    }
    pending = deferred;
  }
  return inserted;
}

/**
 * 在既有事务内把执行计划落到目标库（先清空、再按拓扑序写入）。
 *
 * @remarks 本函数**不开事务**：调用方负责 `BEGIN … COMMIT`，任何抛出都会让
 * 整单回滚，目标库零残留。
 * @param executor - 事务内执行器
 * @param plan - `planImport` 的结果
 * @returns 写入语句数与表数
 */
export async function restorePlan(
  executor: StatementExecutor,
  plan: ImportPlan,
): Promise<{ inserted: number; tables: number }> {
  await truncateTables(executor, plan.tables);
  const inserted = await insertAll(executor, plan.statements);
  return { inserted, tables: plan.tables.length };
}
