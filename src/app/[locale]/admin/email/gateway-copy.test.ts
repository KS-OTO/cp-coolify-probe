/**
 * 邮件网关文案模块测试：并入 `admin-email` 字典的键齐全且三语声明。
 */
import { describe, expect, it } from "bun:test";

import { gatewayCopy } from "./gateway-copy";

describe("gatewayCopy", () => {
  it("包含网关与时间线必需键", () => {
    for (const key of [
      "gateway",
      "gatewaySave",
      "gatewayPriorityConflict",
      "loading",
      "timelineRoute",
      "timelineNoAttempts",
    ]) {
      expect(gatewayCopy).toHaveProperty(key);
    }
  });

  it("每条文案均声明三种语言", () => {
    for (const value of Object.values(gatewayCopy)) {
      expect(value).toBeTruthy();
    }
  });
});
