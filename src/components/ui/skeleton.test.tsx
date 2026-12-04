/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Skeleton } from "./skeleton";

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

describe("Skeleton", () => {
  it("渲染 data-slot 与合并 className", () => {
    const { container, unmount } = renderComponent(<Skeleton className="h-10 w-full" />);
    const el = container.querySelector("[data-slot='skeleton']");
    expect(el).not.toBeNull();
    expect(el!.tagName).toBe("DIV");
    expect(el!.className).toContain("h-10 w-full");
    expect(el!.className).toContain("animate-pulse");
    unmount();
  });
});
