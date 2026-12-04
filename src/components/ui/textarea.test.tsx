/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Textarea } from "./textarea";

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

describe("Textarea", () => {
  it("渲染 textarea 并透传 placeholder / value", () => {
    const { container, unmount } = renderComponent(
      <Textarea placeholder="描述" value="hello" readOnly onChange={() => {}} />,
    );
    const el = container.querySelector("[data-slot='textarea']") as HTMLTextAreaElement;
    expect(el).not.toBeNull();
    expect(el.tagName).toBe("TEXTAREA");
    expect(el.getAttribute("placeholder")).toBe("描述");
    expect(el.value).toBe("hello");
    unmount();
  });

  it("disabled 透传", () => {
    const { container, unmount } = renderComponent(<Textarea disabled />);
    const el = container.querySelector("[data-slot='textarea']") as HTMLTextAreaElement;
    expect(el.disabled).toBe(true);
    unmount();
  });

  it("className 与内置样式合并", () => {
    const { container, unmount } = renderComponent(<Textarea className="my-ta" />);
    const el = container.querySelector("[data-slot='textarea']")!;
    expect(el.className).toContain("my-ta");
    expect(el.className).toContain("min-h-16");
    unmount();
  });
});
