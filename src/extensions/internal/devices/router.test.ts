import { describe, expect, it } from "bun:test";

import { DEVICE_ERROR_STATUS_MAP, devicesRouter } from "./router";

describe("devicesRouter（设备域 + 统计同意接线）", () => {
  it("导出七端点：register / claim / renew / heartbeat / consent / deviceAction / list", () => {
    expect(Object.keys(devicesRouter).toSorted()).toEqual([
      "claim",
      "consent",
      "deviceAction",
      "heartbeat",
      "list",
      "register",
      "renew",
    ]);
  });

  it("错误码 → HTTP 状态映射随路由一同导出（含动作与同意码）", () => {
    expect(DEVICE_ERROR_STATUS_MAP).toEqual({
      "EC-03": 401,
      "EC-31": 403,
      "EC-04": 401,
      "EC-29": 403,
      "EC-30": 404,
      "EC-54": 400,
      "EC-55": 422,
      "EC-59": 422,
      "EC-67": 403,
      "EC-86": 409,
      "EC-98": 409,
      "EC-99": 409,
      "EC-903": 410,
      RATE_LIMITED: 429,
    });
  });
});
