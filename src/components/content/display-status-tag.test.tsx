/// <reference lib="dom" />

/**
 * 用户故事：US-01/06（状态标签展示）。
 */
import { describe, it, expect } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

import React from "react";

import { createRoot } from "react-dom/client";

import { DisplayStatusTag } from "./display-status-tag";

function render(ui: React.ReactElement): string {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(ui);
  });
  const text = container.textContent ?? "";
  React.act(() => {
    root.unmount();
  });
  container.remove();
  return text;
}

describe("DisplayStatusTag（派生状态标签）", () => {
  it("默认文案四态正确", () => {
    expect(render(<DisplayStatusTag status="active" />)).toContain("展示中");
    expect(render(<DisplayStatusTag status="upcoming" />)).toContain("未开始");
    expect(render(<DisplayStatusTag status="expired" />)).toContain("已结束");
    expect(render(<DisplayStatusTag status="inactive" />)).toContain("已停用");
  });

  it("支持自定义文案（多语言由页面字典注入）", () => {
    expect(render(<DisplayStatusTag status="active" label="Active" />)).toContain("Active");
  });
});
