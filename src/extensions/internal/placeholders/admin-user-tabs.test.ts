/**
 * 占位：用户详情 tab 注册（导出面替换落点，空注册断言）。
 */
import { describe, expect, it } from "bun:test";

import { userDetailExtraTabs } from "./admin-user-tabs";

describe("placeholders/admin-user-tabs", () => {
  it("空注册（导出面详情页仅内置 tabs）", () => {
    expect(userDetailExtraTabs).toEqual([]);
  });
});
