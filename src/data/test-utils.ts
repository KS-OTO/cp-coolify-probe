/**
 * DAL 单测共享的假 `DbClient`（按 `kind:table` 回放结果）。
 *
 * 仅测试使用；放在 `.test-utils.ts` 以豁免同名测试门禁。
 */
import { getTableName } from "drizzle-orm";

import type { DbClient } from "@/data/client";

/** 假客户端操作记录 */
export interface FakeDbOp {
  /** 操作类型 */
  kind: "select" | "insert" | "update";
  /** 表名 */
  table: string;
  /** insert/update 载荷 */
  values?: Record<string, unknown>;
  set?: Record<string, unknown>;
}

/** 按操作返回行集 */
export type FakeDbHandler = (op: FakeDbOp) => unknown[];

/** 可编程查询链 */
class FakeQuery {
  private table = "";
  private payload: Partial<FakeDbOp> = {};

  constructor(
    private readonly kind: FakeDbOp["kind"],
    private readonly handlers: Record<string, FakeDbHandler>,
    private readonly log: FakeDbOp[],
  ) {}

  insert(table: unknown): this {
    return this.attach(table);
  }

  update(table: unknown): this {
    return this.attach(table);
  }

  from(table: unknown): this {
    return this.attach(table);
  }

  values(values: Record<string, unknown>): this {
    this.payload.values = values;
    return this;
  }

  set(set: Record<string, unknown>): this {
    this.payload.set = set;
    return this;
  }

  where(): this {
    return this;
  }

  innerJoin(): this {
    return this;
  }

  groupBy(): this {
    return this;
  }

  orderBy(): this {
    return this;
  }

  limit(): this {
    return this;
  }

  returning(): this {
    return this;
  }

  // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
  then(resolve: (rows: unknown[]) => unknown): void {
    const op: FakeDbOp = { ...this.payload, kind: this.kind, table: this.table };
    this.log.push(op);
    const handler = this.handlers[`${this.kind}:${this.table}`] ?? this.handlers[this.kind];
    resolve(handler?.(op) ?? []);
  }

  private attach(table: unknown): this {
    this.table = getTableName(table as never);
    return this;
  }
}

/**
 * 创建假 `DbClient`。
 *
 * @param handlers - 按 `kind:table`（或仅 `kind`）回放
 * @param log - 可选操作日志
 * @returns `DbClient` 替身
 */
export function createFakeDb(
  handlers: Record<string, FakeDbHandler>,
  log: FakeDbOp[] = [],
): DbClient {
  return {
    select: () => new FakeQuery("select", handlers, log),
    insert: (table: unknown) => new FakeQuery("insert", handlers, log).insert(table),
    update: (table: unknown) => new FakeQuery("update", handlers, log).update(table),
    execute: async () => [],
  } as unknown as DbClient;
}
