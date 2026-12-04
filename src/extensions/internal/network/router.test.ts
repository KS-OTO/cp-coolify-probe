/**
 * network 路由出口单测（P2-04）：只暴露两端点与错误映射表。
 */
import { describe, expect, it } from "bun:test";

import { NETWORK_ERROR_STATUS_MAP, networkRouter } from "./router";

describe("networkRouter", () => {
  it("导出键恰为两端点", () => {
    expect(Object.keys(networkRouter).toSorted()).toEqual(["getNetworkPolicy", "putNetworkPolicy"]);
  });

  it("错误映射与契约模块同源", () => {
    expect(NETWORK_ERROR_STATUS_MAP["EC-69"]).toBe(426);
    expect(NETWORK_ERROR_STATUS_MAP["EC-82"]).toBe(409);
    expect(NETWORK_ERROR_STATUS_MAP["EC-98"]).toBe(409);
    expect(Object.keys(NETWORK_ERROR_STATUS_MAP)).toHaveLength(9);
  });
});
