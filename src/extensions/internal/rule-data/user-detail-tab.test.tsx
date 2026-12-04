/// <reference lib="dom" />

/**
 * 用户详情页「规则数据」tab 面板测试（issue #110 US-M5）。
 *
 * 覆盖：RuleDataUserTab 渲染 RuleDataView 并透传 userId。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

// 动态导入例外：mock.module 必须先于被测模块加载注册，静态导入无法满足该顺序。
// 以桩组件替换 ./admin-view（与被测文件同目录，模块路径一致），
// 断言 RuleDataUserTab 以指定 userId 渲染它。
const seen: Array<{ userId?: string }> = [];
const SpyView = (props: { userId?: string }) => {
  seen.push(props);
  return React.createElement("div", { "data-testid": "spy-rule-data-view" }, "SPY_VIEW");
};
mock.module("./admin-view", () => ({ RuleDataView: SpyView }));

const { RuleDataUserTab } = await import("./user-detail-tab");

describe("RuleDataUserTab（US-M5）", () => {
  it("渲染 RuleDataView 并透传 userId", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(RuleDataUserTab, { userId: "u42" })));

    expect(container.querySelector("[data-testid='spy-rule-data-view']")).not.toBeNull();
    expect(container.textContent).toContain("SPY_VIEW");
    expect(seen).toEqual([{ userId: "u42" }]);

    act(() => root.unmount());
    document.body.removeChild(container);
  });
});
