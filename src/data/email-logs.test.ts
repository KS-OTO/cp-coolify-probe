/**
 * 邮件投递日志 DAL 测试（写入字段白名单 + 分页/状态过滤）。
 *
 * @remarks mock `@/db`，只断言 DAL 对外行为与查询形状。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const select = mock();
const insert = mock();
const count = mock();
const execute = mock();
mock.module("@/db", () => ({ db: { select, insert, $count: count, execute } }));

const decryptEmailSecret = mock(async (value: string) => value.replace("enc:", ""));
mock.module("@/lib/email/crypto", () => ({ decryptEmailSecret }));

beforeEach(() => {
  select.mockClear();
  insert.mockClear();
  count.mockClear();
  execute.mockClear();
  decryptEmailSecret.mockClear();
  decryptEmailSecret.mockImplementation(async (value: string) => value.replace("enc:", ""));
});

/** insert().values() 链 */
function insertValuesChain() {
  const values = mock(async () => {});
  insert.mockReturnValue({ values });
  return values;
}

describe("email 投递日志 DAL", () => {
  it("insertEmailDeliveryLog 只写入允许字段与摘要", async () => {
    const values = insertValuesChain();
    const { insertEmailDeliveryLog } = await import("./email-logs");

    await insertEmailDeliveryLog({
      source: "better_auth",
      scenario: "email_verification",
      recipientHash: "hash-value",
      status: "accepted",
      messageId: "msg-1",
    });

    const payload = values.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload).toMatchObject({
      source: "better_auth",
      scenario: "email_verification",
      recipientHash: "hash-value",
      status: "accepted",
      messageId: "msg-1",
    });
    expect(payload.id).toHaveLength(21);
    expect(payload).not.toHaveProperty("recipient");
  });

  it("listEmailDeliveryLogs 带状态筛选时同时过滤列表与总数", async () => {
    const offset = mock(async () => [{ id: "log-1", status: "failed" }]);
    const where = mock(() => ({ orderBy: () => ({ limit: () => ({ offset }) }) }));
    select.mockReturnValue({ from: () => ({ where }) });
    count.mockResolvedValueOnce(1);
    const { listEmailDeliveryLogs } = await import("./email-logs");

    const result = await listEmailDeliveryLogs({ page: 1, pageSize: 20, status: "failed" });

    expect(result).toEqual({ items: [{ id: "log-1", status: "failed" }], total: 1 });
    expect(count.mock.calls[0]?.[1]).toBeDefined();
  });

  it("listEmailDeliveryLogs 无状态筛选时不过滤且按页偏移", async () => {
    const offset = mock(async () => []);
    const limit = mock(() => ({ offset }));
    const where = mock(() => ({ orderBy: () => ({ limit }) }));
    select.mockReturnValue({ from: () => ({ where }) });
    count.mockResolvedValueOnce(0);
    const { listEmailDeliveryLogs } = await import("./email-logs");

    const result = await listEmailDeliveryLogs({ page: 3, pageSize: 10 });

    expect(result).toEqual({ items: [], total: 0 });
    expect(where).toHaveBeenCalledWith(undefined);
    expect(offset).toHaveBeenCalledWith(20);
    expect(count.mock.calls[0]?.[1]).toBeUndefined();
  });
});

describe("listEmailDeliveryTrail", () => {
  it("解密收件人；密文缺失或解密失败时为 null", async () => {
    execute
      .mockResolvedValueOnce([
        { id: "trail-1", status: "failed", recipient_encrypted: "enc:user@example.com" },
        { id: "trail-2", status: "accepted", recipient_encrypted: null },
        { id: "trail-3", status: "dead", recipient_encrypted: "broken" },
      ])
      .mockResolvedValueOnce([{ value: 3 }]);
    decryptEmailSecret.mockImplementation(async (value: string) => {
      if (value === "broken") throw new Error("bad key");
      return value.replace("enc:", "");
    });
    const { listEmailDeliveryTrail } = await import("./email-logs");
    const result = await listEmailDeliveryTrail({ page: 1, pageSize: 20 });

    expect(result.items.map((item) => item.recipient)).toEqual(["user@example.com", null, null]);
    expect(result.items[0]).not.toHaveProperty("recipient_encrypted");
    expect(decryptEmailSecret).toHaveBeenCalledWith("enc:user@example.com", "auth-email-event:trail-1:recipient");
  });

  it("attention + none provider + 关键词 + 时间窗", async () => {
    execute.mockResolvedValueOnce([{ id: "trail-1", status: "failed" }]).mockResolvedValueOnce([{ value: 1 }]);
    const { listEmailDeliveryTrail } = await import("./email-logs");
    const result = await listEmailDeliveryTrail({
      page: 2,
      pageSize: 10,
      status: "attention",
      scenario: "email_verification",
      providerId: "none",
      keyword: "<deadbeef>",
      createdFrom: new Date("2026-08-01T00:00:00.000Z"),
      createdTo: new Date("2026-08-02T00:00:00.000Z"),
    });
    expect(result).toEqual({ items: [{ id: "trail-1", status: "failed", recipient: null }], total: 1 });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("普通状态 + provider id + 非指纹关键词", async () => {
    execute.mockResolvedValueOnce([]).mockResolvedValueOnce([{ value: 0 }]);
    const { listEmailDeliveryTrail } = await import("./email-logs");
    const result = await listEmailDeliveryTrail({
      page: 1,
      pageSize: 20,
      status: "failed",
      providerId: "p1",
      keyword: "msg",
    });
    expect(result).toEqual({ items: [], total: 0 });
  });

  it("无筛选不拼接 WHERE", async () => {
    execute.mockResolvedValueOnce([]).mockResolvedValueOnce([{ value: 0 }]);
    const { listEmailDeliveryTrail } = await import("./email-logs");
    await listEmailDeliveryTrail({ page: 1, pageSize: 20 });
    expect(execute).toHaveBeenCalledTimes(2);
  });
});

describe("listEmailDeliveryAttempts", () => {
  it("按来源与 sourceId 升序返回尝试记录", async () => {
    const orderBy = mock(async () => [
      { id: "l1", status: "failed", errorCode: "SMTP_CONNECT_FAILED" },
      { id: "l2", status: "accepted", errorCode: null },
    ]);
    const where = mock(() => ({ orderBy }));
    select.mockReturnValueOnce({ from: () => ({ where }) });
    const { listEmailDeliveryAttempts } = await import("./email-logs");

    const rows = await listEmailDeliveryAttempts("better_auth", "event-1");

    expect(rows).toHaveLength(2);
    expect(where).toHaveBeenCalled();
    expect(orderBy).toHaveBeenCalled();
  });
});
