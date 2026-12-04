/**
 * 边界接线：用户详情 tab 注册（内部仓库为真实接线；导出面为空占位）。
 */
import { describe, expect, it } from "bun:test";

import { userDetailExtraTabs } from "./admin-user-tabs";

describe("userDetailExtraTabs（内部接线）", () => {
  it("注册「规则数据」tab（value 唯一、组件存在）", () => {
    expect(userDetailExtraTabs.length).toBeGreaterThanOrEqual(1);
    const ruleData = userDetailExtraTabs.find((t) => t.value === "rule-data");
    expect(ruleData).toBeDefined();
    expect(typeof ruleData?.label).toBe("string");
    expect(typeof ruleData?.component).toBe("function");
  });
});
