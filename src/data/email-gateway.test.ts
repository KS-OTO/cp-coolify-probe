/**
 * 邮件网关 DAL 测试：设置、路由列表、保存替换、连接读取与删除保护。
 *
 * @remarks 以链式查询 mock 隔离 Drizzle，仅断言外部行为。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const select = mock();
const insert = mock();
const update = mock();
const deleteMock = mock();
const execute = mock();
const transaction = mock(async (callback: (tx: unknown) => unknown) =>
  callback({ execute, insert, update, delete: deleteMock }),
);
mock.module("@/db", () => ({
  db: { select, insert, update, delete: deleteMock, transaction, execute },
}));
mock.module("nanoid", () => ({ nanoid: () => "route-1" }));

const decryptEmailSecret = mock(async (value: string) => `plain:${value}`);
mock.module("@/lib/email/crypto", () => ({ decryptEmailSecret }));

/** 构造可链式调用、最终可按不同终点 await 的 select 查询。 */
function selectChain(result: unknown) {
  const query: Record<string, unknown> = {};
  for (const method of ["from", "innerJoin", "leftJoin", "where"]) {
    query[method] = () => query;
  }
  query.orderBy = () => query;
  query.limit = async () => result;
  // 部分查询以 where(...) 直接 await，链对象需可 then
  // oxlint-disable-next-line unicorn/no-thenable -- 模拟 Drizzle 可 await 链
  query.then = async (resolve: (value: unknown) => unknown) => resolve(result);
  return query;
}

function txUpdateChain() {
  const where = mock(async () => {});
  const set = mock(() => ({ where }));
  return { set, where };
}

function txDeleteChain() {
  const where = mock(async () => {});
  return { where };
}

function txInsertChain() {
  const values = mock(async () => {});
  return { values };
}

const connectionRow = {
  id: "r1",
  providerId: "p1",
  providerName: "SMTP",
  providerHost: "smtp.example.com",
  fromAddress: "noreply@example.com",
  priority: 1,
  dailyLimit: 300,
  maxRetries: 3,
  sentToday: 0,
  gatewayId: "default",
  timezone: "Asia/Shanghai",
  sourceId: "better_auth",
  port: 465,
  secure: true,
  username: "u",
  passwordEncrypted: "cipher",
  fromName: "App",
  replyTo: null,
};

beforeEach(() => {
  select.mockReset();
  insert.mockReset();
  update.mockReset();
  deleteMock.mockReset();
  execute.mockReset();
  transaction.mockClear();
  decryptEmailSecret.mockReset();
  decryptEmailSecret.mockImplementation(async (value: string) => `plain:${value}`);
  insert.mockImplementation(() => txInsertChain());
  update.mockImplementation(() => txUpdateChain());
  deleteMock.mockImplementation(() => txDeleteChain());
});

describe("网关设置与路由列表", () => {
  it("读取设置；缺失时回退 UTC", async () => {
    const { getEmailGatewaySettings } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([{ id: "default", timezone: "Asia/Tokyo" }]));
    expect(await getEmailGatewaySettings()).toEqual({ id: "default", timezone: "Asia/Tokyo" });
    select.mockReturnValueOnce(selectChain([]));
    expect(await getEmailGatewaySettings()).toEqual({ id: "default", timezone: "UTC" });
  });

  it("按优先级列出路由与今日成功数", async () => {
    const { listEmailGatewayRoutes } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([{ id: "default", timezone: "UTC" }])).mockReturnValueOnce(
      selectChain([
        {
          id: "r1",
          providerId: "p1",
          providerName: "SMTP",
          providerHost: "smtp.example.com",
          fromAddress: "noreply@example.com",
          priority: 1,
          dailyLimit: 300,
          maxRetries: 3,
          sentToday: 7,
        },
      ]),
    );
    expect(await listEmailGatewayRoutes(new Date("2026-12-03T12:00:00Z"))).toEqual([
      expect.objectContaining({ providerId: "p1", priority: 1, sentToday: 7 }),
    ]);
    expect(select).toHaveBeenCalledTimes(2);
  });
});

describe("saveEmailGateway", () => {
  it("锁定网关行、更新时间并整体替换路由", async () => {
    const { saveEmailGateway } = await import("./email-gateway");
    execute.mockResolvedValueOnce([{ timezone: "UTC" }]);
    await saveEmailGateway({
      timezone: "Asia/Shanghai",
      routes: [{ providerId: "p1", priority: 1, dailyLimit: 100, maxRetries: 2 }],
      now: new Date("2026-12-03T12:00:00Z"),
    });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("空路由仅清空，不插入", async () => {
    const { saveEmailGateway } = await import("./email-gateway");
    execute.mockResolvedValueOnce([{ timezone: "UTC" }]);
    await saveEmailGateway({
      timezone: "UTC",
      routes: [],
      now: new Date("2026-12-03T12:00:00Z"),
    });
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(insert).not.toHaveBeenCalled();
  });

  it("跨时区切换把当日用量并入新记账日期", async () => {
    const { saveEmailGateway } = await import("./email-gateway");
    execute.mockResolvedValueOnce([{ timezone: "UTC" }]);
    await saveEmailGateway({
      timezone: "Pacific/Kiritimati",
      routes: [{ providerId: "p1", priority: 1, dailyLimit: 100, maxRetries: 2 }],
      now: new Date("2026-12-03T12:00:00Z"),
    });
    // 锁行 + 迁移用量 + 迁移预留
    expect(execute).toHaveBeenCalledTimes(3);
  });
});

describe("路由连接读取", () => {
  it("解密密码并返回连接", async () => {
    const { getFirstGatewayRoute } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([connectionRow]));
    expect(await getFirstGatewayRoute()).toEqual(
      expect.objectContaining({ password: "plain:cipher", timezone: "Asia/Shanghai" }),
    );
    expect(decryptEmailSecret).toHaveBeenCalledWith("cipher", "email-provider:p1:password");
  });

  it("无行返回 null", async () => {
    const { getGatewayRouteByPriority } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([]));
    expect(await getGatewayRouteByPriority(2)).toBeNull();
  });

  it("解密失败抛出稳定错误码", async () => {
    const { getNextGatewayRouteAfter } = await import("./email-gateway");
    decryptEmailSecret.mockRejectedValueOnce(new Error("bad key"));
    select.mockReturnValueOnce(selectChain([connectionRow]));
    await expect(getNextGatewayRouteAfter(1)).rejects.toThrow("EMAIL_CREDENTIAL_DECRYPT_FAILED");
  });

  it("按账号读取路由", async () => {
    const { getGatewayRouteForProvider } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([connectionRow]));
    expect(await getGatewayRouteForProvider("p1")).toEqual(expect.objectContaining({ providerId: "p1", priority: 1 }));
  });
});

describe("存在性与映射", () => {
  it("按来源判断是否有可投递路由", async () => {
    const { hasGatewayRouteForSource } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([{ id: "r1" }]));
    expect(await hasGatewayRouteForSource("better_auth")).toBe(true);
    select.mockReturnValueOnce(selectChain([]));
    expect(await hasGatewayRouteForSource("better_auth")).toBe(false);
  });

  it("判断账号是否在网关内", async () => {
    const { isProviderInGateway } = await import("./email-gateway");
    select.mockReturnValueOnce(selectChain([{ id: "r1" }]));
    expect(await isProviderInGateway("p1")).toBe(true);
    select.mockReturnValueOnce(selectChain([]));
    expect(await isProviderInGateway("p1")).toBe(false);
  });

  it("返回账号到优先级的映射", async () => {
    const { listProviderGatewayPriorities } = await import("./email-gateway");
    select.mockReturnValueOnce(
      selectChain([
        { providerId: "p1", priority: 2 },
        { providerId: "p2", priority: 1 },
      ]),
    );
    const map = await listProviderGatewayPriorities();
    expect(map.get("p1")).toBe(2);
    expect(map.get("p2")).toBe(1);
  });
});
