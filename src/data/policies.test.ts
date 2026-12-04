/**
 * 方案 DAL 单测（P2-01）：读缺省、建集、唯一冲突、改名 CAS 与归档只读。
 *
 * db 用可编程替身：只实现本 DAL 用到的链式方法，事务直接透传，使
 * 「部分唯一索引 → LIMIT_REACHED」「expectedRevision 不符 → REVISION_CONFLICT」
 * 在无库环境下仍可断言。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

interface PolicyRow {
  policyId: string;
  accountId: string;
  name: string;
  status: string;
  policyRevision: number;
  entriesRevision: number;
  networkPolicyRevision: number;
  mergeSpecVersion: string;
  createdAt: Date;
  updatedAt: Date;
}

const state = {
  rows: [] as PolicyRow[],
  inserts: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  insertError: null as unknown,
  count: 0,
};

/** 单表链式替身：所有查询落在 `state.rows` 上 */
const client = {
  select: (projection?: Record<string, unknown>) => ({
    from: () => ({
      where: () => {
        const chain = {
          limit: async () => state.rows,
          orderBy: async () => state.rows,
          for: () => chain,
          // oxlint-disable-next-line unicorn/no-thenable -- Drizzle 查询 mock 故意提供 thenable，供 await 链消费
          then: (resolve: (rows: unknown[]) => unknown) => {
            const rows =
              projection === undefined
                ? state.rows
                : [{ total: state.count }].map((row) =>
                    Object.fromEntries(Object.keys(projection).map((key) => [key, row.total])),
                  );
            return Promise.resolve(resolve(rows));
          },
        };
        return chain;
      },
    }),
  }),
  insert: () => ({
    values: (values: Record<string, unknown>) => ({
      returning: async () => {
        if (state.insertError !== null) throw state.insertError;
        state.inserts.push(values);
        const row: PolicyRow = {
          policyId: String(values.policyId),
          accountId: String(values.accountId),
          name: String(values.name),
          status: "active",
          policyRevision: 1,
          entriesRevision: 0,
          networkPolicyRevision: 1,
          mergeSpecVersion: "1",
          createdAt: values.createdAt as Date,
          updatedAt: values.updatedAt as Date,
        };
        state.rows = [row];
        return [row];
      },
    }),
  }),
  update: () => ({
    set: (values: Record<string, unknown>) => ({
      where: () => ({
        returning: async () => {
          state.updates.push(values);
          const current = state.rows[0];
          if (current === undefined) return [];
          const row: PolicyRow = {
            ...current,
            name: String(values.name),
            policyRevision: current.policyRevision + 1,
            updatedAt: values.updatedAt as Date,
          };
          state.rows = [row];
          return [row];
        },
      }),
    }),
  }),
};

mock.module("@/db", () => ({
  db: {
    select: client.select,
    insert: client.insert,
    update: client.update,
    transaction: async (run: (tx: typeof client) => Promise<unknown>) => run(client),
  },
}));

const { PolicyDomainError, countPolicies, createPolicy, listPolicies, readPolicy, renamePolicy } =
  await import("./policies");

const NOW = new Date("2026-11-21T00:00:00.000Z");

/** 现有方案行 */
function policyRow(overrides: Partial<PolicyRow> = {}): PolicyRow {
  return {
    policyId: "pp_01",
    accountId: "acc_01",
    name: "家用",
    status: "active",
    policyRevision: 3,
    entriesRevision: 2,
    networkPolicyRevision: 1,
    mergeSpecVersion: "1",
    createdAt: new Date("2026-11-20T00:00:00.000Z"),
    updatedAt: new Date("2026-11-20T00:00:00.000Z"),
    ...overrides,
  };
}

/** 捕获领域错误码 */
async function domainCode(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
  } catch (error) {
    if (error instanceof PolicyDomainError) return error.code;
    throw error;
  }
  return null;
}

beforeEach(() => {
  state.rows = [];
  state.inserts = [];
  state.updates = [];
  state.insertError = null;
  state.count = 0;
});

describe("policies DAL（P2-01）", () => {
  it("读无方案返回 null，有行则映射读模型", async () => {
    expect(await readPolicy("pp_missing")).toBeNull();
    state.rows = [policyRow()];
    const record = await readPolicy("pp_01");
    expect(record?.policyRevision).toBe(3);
    expect(record?.entriesRevision).toBe(2);
  });

  it("countPolicies 只认 active 计数结果", async () => {
    state.count = 1;
    expect(await countPolicies("acc_01")).toBe(1);
    state.count = 0;
    expect(await countPolicies("acc_01")).toBe(0);
  });

  it("listPolicies 按创建时间升序映射", async () => {
    state.rows = [policyRow(), policyRow({ policyId: "pp_02", name: "办公" })];
    const list = await listPolicies("acc_01");
    expect(list.map((item) => item.policyId)).toEqual(["pp_01", "pp_02"]);
  });

  it("建集生成 pp_ 前缀 id 并写入 active 状态", async () => {
    const created = await createPolicy({ accountId: "acc_01", name: "家用", now: NOW });
    expect(created.policyId).toMatch(/^pp_[0-9A-Za-z]{4,32}$/);
    expect(state.inserts[0]?.status).toBe("active");
    expect(state.inserts[0]?.accountId).toBe("acc_01");
  });

  it("部分唯一索引冲突（23505）映射为 LIMIT_REACHED", async () => {
    state.insertError = Object.assign(new Error("duplicate key"), {
      code: "23505",
      cause: undefined,
    });
    expect(await domainCode(() => createPolicy({ accountId: "acc_01", name: "第二个", now: NOW }))).toBe(
      "LIMIT_REACHED",
    );
  });

  it("改名推进 policyRevision 并回旧名", async () => {
    state.rows = [policyRow()];
    const { record, previousName } = await renamePolicy({
      policyId: "pp_01",
      accountId: "acc_01",
      name: "家里",
      now: NOW,
    });
    expect(previousName).toBe("家用");
    expect(record.name).toBe("家里");
    expect(record.policyRevision).toBe(4);
  });

  it("改名：不存在 / 已归档 / 版本冲突分别报领域码", async () => {
    expect(await domainCode(() => renamePolicy({ policyId: "pp_x", accountId: "acc_01", name: "x", now: NOW }))).toBe(
      "NOT_FOUND",
    );

    state.rows = [policyRow({ status: "archived" })];
    expect(await domainCode(() => renamePolicy({ policyId: "pp_01", accountId: "acc_01", name: "x", now: NOW }))).toBe(
      "ARCHIVED",
    );

    state.rows = [policyRow({ policyRevision: 3 })];
    expect(
      await domainCode(() =>
        renamePolicy({
          policyId: "pp_01",
          accountId: "acc_01",
          name: "x",
          expectedRevision: 2,
          now: NOW,
        }),
      ),
    ).toBe("REVISION_CONFLICT");
  });
});
