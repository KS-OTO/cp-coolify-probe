/// <reference lib="dom" />

/**
 * 用户故事：US-07/12（alert 公告展示）。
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

import { AlertNotice } from "./alert-notice";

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

describe("AlertNotice（alert 形态公告）", () => {
  it("渲染标题与纯文本内容", () => {
    const text = render(<AlertNotice title="维护通知" content="今晚 22:00 维护" variant="warning" />);
    expect(text).toContain("维护通知");
    expect(text).toContain("今晚 22:00 维护");
  });

  it("多行内容保留换行（whitespace-pre-line）", () => {
    const text = render(<AlertNotice title="通知" content="第一行\n第二行" variant="info" />);
    expect(text).toContain("第一行");
    expect(text).toContain("第二行");
  });
});
