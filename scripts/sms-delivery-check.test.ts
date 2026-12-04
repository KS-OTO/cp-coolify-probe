import { describe, expect, it } from "bun:test";

import { cstSendDate, latestVerdict, parseArgs } from "./sms-delivery-check";

describe("sms-delivery-check", () => {
  it("按北京时间计算发送日期", () => {
    expect(cstSendDate(new Date("2026-11-03T16:30:00Z"))).toBe("20261104");
    expect(cstSendDate(new Date("2026-11-03T01:00:00Z"))).toBe("20261103");
  });

  it("解析 --phone/--date，手机号归一为数字", () => {
    expect(parseArgs(["--phone", "+86 182-2852-3819", "--phone", "15555307030", "--date", "20261103"])).toEqual({
      phones: ["8618228523819", "15555307030"],
      sendDate: "20261103",
    });
    expect(() => parseArgs([])).toThrow("至少提供一个 --phone");
    expect(() => parseArgs(["--date", "2026-11-03"])).toThrow("yyyyMMdd");
    expect(() => parseArgs(["--phone"])).toThrow("需要手机号");
  });

  it("最近一条回执判定 delivered/failed/pending/missing", () => {
    const base = {
      phoneNumber: "1",
      content: null,
      sendDate: null,
      receiveDate: null,
      templateCode: null,
    };
    expect(latestVerdict([]).status).toBe("missing");
    expect(latestVerdict([{ ...base, sendStatus: 3, errCode: "DELIVERED" }])).toEqual({
      status: "delivered",
      errCode: "DELIVERED",
    });
    expect(latestVerdict([{ ...base, sendStatus: 2, errCode: "PORT_NOT_REGISTERED" }])).toEqual({
      status: "failed",
      errCode: "PORT_NOT_REGISTERED",
    });
    expect(latestVerdict([{ ...base, sendStatus: 1, errCode: null }]).status).toBe("pending");
  });
});
