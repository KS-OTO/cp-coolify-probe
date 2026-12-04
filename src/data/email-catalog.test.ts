/**
 * 邮件目录 DAL 测试：管理源切换、场景与模板读取、场景更新校验。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const select = mock();
const update = mock();
const transaction = mock(async (callback: (tx: unknown) => unknown) => callback({ select, update }));
mock.module("@/db", () => ({ db: { select, update, transaction } }));

/** 可链式调用、支持 await 终点的查询。 */
function chain(result: unknown) {
  const query: Record<string, unknown> = {};
  for (const method of ["from", "where", "innerJoin"]) query[method] = () => query;
  query.orderBy = () => query;
  query.limit = async () => result;
  query.returning = async () => result;
  // oxlint-disable-next-line unicorn/no-thenable -- 模拟 Drizzle 可 await 链
  query.then = async (resolve: (value: unknown) => unknown) => resolve(result);
  return query;
}

function txUpdateChain(rows: unknown[]) {
  const returning = mock(async () => rows);
  const where = mock(() => ({ returning }));
  const set = mock(() => ({ where }));
  return { set, where, returning };
}

beforeEach(() => {
  select.mockReset();
  update.mockReset();
  transaction.mockClear();
});

describe("管理源", () => {
  it("列出管理源", async () => {
    const { listEmailManagementSources } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([{ id: "better_auth", implemented: true }]));
    expect(await listEmailManagementSources()).toEqual([{ id: "better_auth", implemented: true }]);
  });

  it("未实现来源明确拒绝", async () => {
    const { setActiveEmailManagementSource } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([]));
    await expect(setActiveEmailManagementSource("casdoor")).rejects.toThrow("SOURCE_NOT_AVAILABLE");
  });

  it("切换来源：先清空其他启用项再启用目标", async () => {
    const { setActiveEmailManagementSource } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([{ id: "better_auth", implemented: true }]));
    const first = txUpdateChain([]);
    const second = txUpdateChain([{ id: "better_auth", enabled: true }]);
    update.mockReturnValueOnce(first).mockReturnValueOnce(second);
    expect(await setActiveEmailManagementSource("better_auth")).toEqual({
      id: "better_auth",
      enabled: true,
    });
  });

  it("目标更新未命中抛 SOURCE_NOT_AVAILABLE", async () => {
    const { setActiveEmailManagementSource } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([{ id: "better_auth", implemented: true }]));
    update.mockReturnValueOnce(txUpdateChain([])).mockReturnValueOnce(txUpdateChain([]));
    await expect(setActiveEmailManagementSource("better_auth")).rejects.toThrow("SOURCE_NOT_AVAILABLE");
  });
});

describe("场景与模板", () => {
  it("列出场景与模板", async () => {
    const { listEmailScenarios, listEmailTemplates } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([{ scenario: { scenarioKey: "magic_link" } }]));
    expect(await listEmailScenarios()).toHaveLength(1);
    select.mockReturnValueOnce(chain([{ id: "t1" }]));
    expect(await listEmailTemplates()).toEqual([{ id: "t1" }]);
  });

  it("读取启用场景；缺失返回 null", async () => {
    const { getEnabledEmailScenario } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([{ scenario: { scenarioKey: "magic_link" } }]));
    expect(await getEnabledEmailScenario("magic_link")).not.toBeNull();
    select.mockReturnValueOnce(chain([]));
    expect(await getEnabledEmailScenario("magic_link")).toBeNull();
  });

  it("更新场景：活动模板必须同场景", async () => {
    const { updateEmailScenario } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([]));
    await expect(updateEmailScenario("magic_link", { enabled: true, activeTemplateId: "t1" })).rejects.toThrow(
      "TEMPLATE_NOT_FOUND",
    );
  });

  it("更新场景成功；未命中抛 EMAIL_SCENARIO_NOT_FOUND", async () => {
    const { updateEmailScenario } = await import("./email-catalog");
    select.mockReturnValueOnce(chain([{ id: "t1" }]));
    update.mockReturnValueOnce(txUpdateChain([{ scenarioKey: "magic_link", enabled: true }]));
    expect(await updateEmailScenario("magic_link", { enabled: true, activeTemplateId: "t1" })).toEqual({
      scenarioKey: "magic_link",
      enabled: true,
    });

    select.mockReturnValueOnce(chain([{ id: "t1" }]));
    update.mockReturnValueOnce(txUpdateChain([]));
    await expect(updateEmailScenario("magic_link", { enabled: true, activeTemplateId: "t1" })).rejects.toThrow(
      "EMAIL_SCENARIO_NOT_FOUND",
    );
  });
});
