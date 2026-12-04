/// <reference lib="dom" />

/**
 * 用户故事：US-11/13（公告条展示与关闭）。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React from "react";

import { createRoot } from "react-dom/client";

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () => ({ closeLabel: "关闭公告" }),
}));

mock.module("intlayer", () => ({
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

import { AnnouncementBar } from "./announcement-bar";

function render(ui: React.ReactElement): { text: string; container: HTMLElement; unmount: () => void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  React.act(() => {
    root.render(ui);
  });
  return {
    text: container.textContent ?? "",
    container,
    unmount: () => {
      React.act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
  try {
    sessionStorage.clear();
  } catch {
    // 忽略
  }
});

describe("AnnouncementBar（顶部公告条）", () => {
  it("无公告时不渲染", () => {
    const { text, unmount } = render(<AnnouncementBar announcement={null} />);
    expect(text).toBe("");
    unmount();
  });

  it("展示公告标题（US-11）", () => {
    const { text, unmount } = render(<AnnouncementBar announcement={{ id: "a1", title: "系统维护通知" }} />);
    expect(text).toContain("系统维护通知");
    unmount();
  });

  it("点击关闭后消失（会话记忆，US-13）", () => {
    const { container, text, unmount } = render(<AnnouncementBar announcement={{ id: "a1", title: "通知" }} />);
    expect(text).toContain("通知");
    const closeButton = container.querySelector("button");
    expect(closeButton).not.toBeNull();
    React.act(() => {
      closeButton?.click();
    });
    expect(container.textContent).toBe("");
    unmount();
  });
});
