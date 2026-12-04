/**
 * 备份导出/导入纯逻辑单测（P1-8）。
 *
 * 锁三件事：外键拓扑序（父表先于子表，旧备份也能回导）、INSERT 渲染与恢复计划、
 * 事务内的「先清空、再写入、外键失败留到下一轮」语义。
 */
import { describe, expect, it } from "bun:test";

import {
  escapeArray,
  escapeValue,
  planImport,
  renderDumpSql,
  topologicalTableOrder,
  type FkEdge,
  type TableDump,
} from "./db-dump";
import { restorePlan } from "./db-restore";

/** 造一份带 in-memory 失败注入的执行器替身（`unsafe` 记录全部语句） */
function fakeExecutor(
  options: {
    failOnce?: readonly string[];
    failAlways?: readonly string[];
  } = {},
) {
  const queries: string[] = [];
  const failOnce = new Set(options.failOnce ?? []);
  const failAlways = new Set(options.failAlways ?? []);
  const foreignKeyError = (): Error =>
    Object.assign(new Error("insert or update on table violates foreign key constraint"), {
      code: "23503",
    });

  return {
    queries,
    unsafe: async (query: string): Promise<unknown> => {
      queries.push(query);
      if (failAlways.has(query)) throw foreignKeyError();
      if (failOnce.delete(query)) throw foreignKeyError();
      return [];
    },
  };
}

/** 单列表快照（测试用最小形状） */
function oneColumnDump(table: string, column: string, values: readonly string[]): TableDump {
  return {
    table,
    columns: [column],
    arrayColumns: [],
    rows: values.map((value) => ({ [column]: value })),
  };
}

describe("topologicalTableOrder", () => {
  it("父表先于子表（app_feedback 在 devices / diagnostic_bundles 之后）", () => {
    const edges: FkEdge[] = [
      { child: "app_feedback", parent: "devices" },
      { child: "app_feedback", parent: "diagnostic_bundles" },
      { child: "diagnostic_bundles", parent: "devices" },
      { child: "device_sessions", parent: "devices" },
      { child: "organizations", parent: "organizations" },
    ];
    const order = topologicalTableOrder(
      ["app_feedback", "devices", "diagnostic_bundles", "device_sessions", "organizations"],
      edges,
    );
    expect(order).toHaveLength(5);
    expect(order.indexOf("devices")).toBeLessThan(order.indexOf("diagnostic_bundles"));
    expect(order.indexOf("diagnostic_bundles")).toBeLessThan(order.indexOf("app_feedback"));
    expect(order.indexOf("devices")).toBeLessThan(order.indexOf("device_sessions"));
  });

  it("同图重复调用顺序一致（可 diff），自引用边被忽略", () => {
    const tables = ["users", "devices", "app_feedback"];
    const edges: FkEdge[] = [
      { child: "app_feedback", parent: "devices" },
      { child: "devices", parent: "users" },
      { child: "users", parent: "users" },
    ];
    const first = topologicalTableOrder(tables, edges);
    expect(first).toEqual(topologicalTableOrder([...tables].toReversed(), edges));
    expect(first).toEqual(["users", "devices", "app_feedback"]);
  });

  it("互引环不死循环：剩余表按名字补齐", () => {
    const order = topologicalTableOrder(
      ["b", "a"],
      [
        { child: "a", parent: "b" },
        { child: "b", parent: "a" },
      ],
    );
    expect(order).toEqual(["a", "b"]);
  });

  it("忽略外键图里不存在的表", () => {
    const order = topologicalTableOrder(
      ["devices"],
      [
        { child: "app_feedback", parent: "devices" },
        { child: "devices", parent: "app_accounts" },
      ],
    );
    expect(order).toEqual(["devices"]);
  });
});

describe("renderDumpSql", () => {
  it("按拓扑序输出时，父表 INSERT 出现在子表之前", () => {
    const dumps = new Map<string, TableDump>([
      ["app_feedback", oneColumnDump("app_feedback", "id", ["fb_1"])],
      ["devices", oneColumnDump("devices", "device_id", ["dev_1"])],
      ["diagnostic_bundles", oneColumnDump("diagnostic_bundles", "id", ["diag_1"])],
    ]);
    const order = topologicalTableOrder(
      [...dumps.keys()],
      [
        { child: "app_feedback", parent: "devices" },
        { child: "app_feedback", parent: "diagnostic_bundles" },
        { child: "diagnostic_bundles", parent: "devices" },
      ],
    );
    const text = renderDumpSql({
      dumps: order.map((table) => {
        const dump = dumps.get(table);
        if (dump === undefined) throw new Error(`缺夹具：${table}`);
        return dump;
      }),
      generatedAt: "2026-11-25T00:00:00.000Z",
    });

    const devicesAt = text.indexOf('INSERT INTO "devices"');
    const bundlesAt = text.indexOf('INSERT INTO "diagnostic_bundles"');
    const feedbackAt = text.indexOf('INSERT INTO "app_feedback"');
    expect(devicesAt).toBeGreaterThan(-1);
    expect(devicesAt).toBeLessThan(bundlesAt);
    expect(bundlesAt).toBeLessThan(feedbackAt);
    expect(text).toContain("BEGIN;");
    expect(text).toContain("COMMIT;");
    expect(text.endsWith("\n")).toBe(true);
  });

  it("0 行表只留注释，不产生空 INSERT", () => {
    const text = renderDumpSql({
      dumps: [oneColumnDump("placements", "id", [])],
      generatedAt: "2026-11-25T00:00:00.000Z",
    });
    expect(text).toContain("-- placements: 0 rows");
    expect(text).not.toContain('INSERT INTO "placements"');
  });
});

describe("字面量转义", () => {
  it("单引号、布尔、NULL、对象（jsonb）", () => {
    expect(escapeValue("O'Brien")).toBe("'O''Brien'");
    expect(escapeValue(true)).toBe("true");
    expect(escapeValue(null)).toBe("NULL");
    expect(escapeValue({ ch: "web" })).toBe(`'{"ch":"web"}'`);
    expect(escapeValue(Number.NaN)).toBe("NULL");
  });

  it("数组列按 PG 数组字面量编码（反斜杠与引号转义）", () => {
    expect(escapeArray(["a", 'b"c'])).toBe(`'{"a","b\\"c"}'`);
    expect(escapeArray(null)).toBe("NULL");
  });
});

describe("planImport", () => {
  const backup = [
    'INSERT INTO "users" ("id") VALUES (\'u1\');',
    'INSERT INTO "app_feedback" ("id") VALUES (\'f1\');',
    'INSERT INTO "devices" ("device_id") VALUES (\'d1\');',
    'INSERT INTO "devices" ("device_id") VALUES (\'d2\');',
    "INSERT INTO broken VALUES (1);",
  ].join("\n");

  it("按目标库拓扑序分组，父表在前；表内保持原序", () => {
    const plan = planImport(backup, ["devices", "users", "app_feedback", "app_accounts"]);
    expect(plan.tables).toEqual(["devices", "users", "app_feedback"]);
    expect(plan.statements[0]).toContain('"devices"');
    expect(plan.statements[1]).toContain("'d2'");
    expect(plan.statements.at(-1)).toContain('"app_feedback"');
    expect(plan.missingTables).toEqual([]);
    expect(plan.unparsed).toHaveLength(1);
  });

  it("旧备份（字母序）也能被目标库外键序纠正：app_feedback 移到 devices 之后", () => {
    const oldBackup = [
      'INSERT INTO "app_feedback" ("id") VALUES (\'f1\');',
      'INSERT INTO "devices" ("device_id") VALUES (\'d1\');',
    ].join("\n");
    const plan = planImport(oldBackup, ["devices", "app_feedback"]);
    expect(plan.statements[0]).toContain('"devices"');
    expect(plan.statements[1]).toContain('"app_feedback"');
  });

  it("目标库缺表时把表名交回调用方（fail-closed）", () => {
    const plan = planImport('INSERT INTO "legacy_table" ("id") VALUES (1);', ["devices"]);
    expect(plan.missingTables).toEqual(["legacy_table"]);
  });
});

describe("restorePlan", () => {
  const plan = {
    statements: [
      'INSERT INTO "devices" ("device_id") VALUES (\'d1\');',
      'INSERT INTO "app_feedback" ("id") VALUES (\'f1\');',
    ],
    tables: ["devices", "app_feedback"],
    missingTables: [],
    unparsed: [],
  };

  it("先单条 TRUNCATE（子表在前），再按序写入", async () => {
    const executor = fakeExecutor();
    const result = await restorePlan(executor, plan);
    expect(result).toEqual({ inserted: 2, tables: 2 });
    expect(executor.queries[0]).toBe('TRUNCATE TABLE "app_feedback", "devices" CASCADE');
    expect(executor.queries[1]).toBe("SAVEPOINT import_attempt");
    expect(executor.queries[2]).toBe('INSERT INTO "devices" ("device_id") VALUES (\'d1\');');
  });

  it("外键暂不满足的行留到下一轮并最终写入", async () => {
    const executor = fakeExecutor({ failOnce: [plan.statements[1] ?? ""] });
    const result = await restorePlan(executor, plan);
    expect(result.inserted).toBe(2);
    expect(executor.queries.filter((query) => query === plan.statements[1])).toHaveLength(2);
    // 失败尝试必须先回滚到保存点，否则事务会停在 aborted 状态
    expect(executor.queries).toContain("ROLLBACK TO SAVEPOINT import_attempt");
  });

  it("某轮零进展即失败（由外层事务整体回滚）", async () => {
    const executor = fakeExecutor({ failAlways: [plan.statements[1] ?? ""] });
    await expect(restorePlan(executor, plan)).rejects.toThrow(/无法满足外键/);
  });

  it("非外键错误立即上抛，不吞成重试", async () => {
    const executor = {
      queries: [] as string[],
      unsafe: async (query: string): Promise<unknown> => {
        executor.queries.push(query);
        if (query.startsWith('INSERT INTO "devices"')) throw new Error("syntax error at end of input");
        return [];
      },
    };
    await expect(restorePlan(executor, plan)).rejects.toThrow("syntax error at end of input");
    expect(executor.queries).toContain("ROLLBACK TO SAVEPOINT import_attempt");
  });
});
