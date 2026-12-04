/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Label } from "./label";

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("Label", () => {
  it("渲染 label 元素、data-slot 与文本", () => {
    const { container, unmount } = renderComponent(<Label>用户名</Label>);
    const el = container.querySelector("[data-slot='label']");
    expect(el).not.toBeNull();
    expect(el!.tagName).toBe("LABEL");
    expect(el!.textContent).toContain("用户名");
    unmount();
  });

  it("htmlFor 透传", () => {
    const { container, unmount } = renderComponent(<Label htmlFor="username">用户名</Label>);
    const el = container.querySelector("[data-slot='label']") as HTMLLabelElement;
    expect(el.htmlFor).toBe("username");
    unmount();
  });

  it("className 与内置样式合并", () => {
    const { container, unmount } = renderComponent(<Label className="my-label">x</Label>);
    const el = container.querySelector("[data-slot='label']")!;
    expect(el.className).toContain("my-label");
    expect(el.className).toContain("font-medium");
    unmount();
  });
});
