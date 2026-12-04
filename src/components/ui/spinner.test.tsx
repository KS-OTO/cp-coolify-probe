/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Spinner } from "./spinner";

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

describe("Spinner", () => {
  it("渲染 svg，带 role=status 与 aria-label=Loading", () => {
    const { container, unmount } = renderComponent(<Spinner />);
    const el = container.querySelector("svg[role='status']");
    expect(el).not.toBeNull();
    expect(el!.getAttribute("aria-label")).toBe("Loading");
    expect(el!.className).toContain("animate-spin");
    unmount();
  });

  it("className 合并", () => {
    const { container, unmount } = renderComponent(<Spinner className="size-6" />);
    const el = container.querySelector("svg[role='status']")!;
    expect(el.className).toContain("size-6");
    unmount();
  });
});
