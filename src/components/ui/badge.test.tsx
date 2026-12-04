/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Badge } from "./badge";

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

describe("Badge", () => {
  it("渲染默认 badge 与 children", () => {
    const { container, unmount } = renderComponent(<Badge>New</Badge>);
    const el = container.querySelector("[data-slot='badge']");
    expect(el).not.toBeNull();
    expect(el!.tagName).toBe("SPAN");
    expect(el!.getAttribute("data-variant")).toBe("default");
    expect(el!.textContent).toContain("New");
    expect(el!.className).toContain("bg-primary");
    unmount();
  });

  it("variant 映射到 data-variant 与对应 className", () => {
    const { container, unmount } = renderComponent(<Badge variant="outline">Tag</Badge>);
    const el = container.querySelector("[data-slot='badge']")!;
    expect(el.getAttribute("data-variant")).toBe("outline");
    expect(el.className).toContain("border-border");
    unmount();
  });

  it("className 与内置样式合并", () => {
    const { container, unmount } = renderComponent(<Badge className="extra">X</Badge>);
    const el = container.querySelector("[data-slot='badge']")!;
    expect(el.className).toContain("extra");
    expect(el.className).toContain("rounded-full");
    unmount();
  });
});
