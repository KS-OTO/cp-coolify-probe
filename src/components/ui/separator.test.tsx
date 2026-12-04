/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Separator } from "./separator";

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

describe("Separator", () => {
  it("默认渲染 horizontal separator，带 data-slot 与 data-orientation", () => {
    const { container, unmount } = renderComponent(<Separator />);
    const el = container.querySelector("[data-slot='separator']");
    expect(el).not.toBeNull();
    expect(el!.getAttribute("data-orientation")).toBe("horizontal");
    unmount();
  });

  it("orientation=vertical 生效", () => {
    const { container, unmount } = renderComponent(<Separator orientation="vertical" />);
    const el = container.querySelector("[data-slot='separator']")!;
    expect(el.getAttribute("data-orientation")).toBe("vertical");
    unmount();
  });

  it("className 与内置样式合并", () => {
    const { container, unmount } = renderComponent(<Separator className="my-sep" />);
    const el = container.querySelector("[data-slot='separator']")!;
    expect(el.className).toContain("my-sep");
    expect(el.className).toContain("bg-border");
    unmount();
  });
});
