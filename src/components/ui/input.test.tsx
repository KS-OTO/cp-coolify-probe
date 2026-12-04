/// <reference lib="dom" />
import { describe, it, expect } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Input } from "./input";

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

describe("Input", () => {
  it("渲染 input 并透传 placeholder / value / type", () => {
    const { container, unmount } = renderComponent(
      <Input type="email" placeholder="邮箱" value="a@b.c" readOnly onChange={() => {}} />,
    );
    const el = container.querySelector("[data-slot='input']") as HTMLInputElement;
    expect(el).not.toBeNull();
    expect(el.tagName).toBe("INPUT");
    expect(el.getAttribute("type")).toBe("email");
    expect(el.getAttribute("placeholder")).toBe("邮箱");
    expect(el.value).toBe("a@b.c");
    unmount();
  });

  it("disabled 透传", () => {
    const { container, unmount } = renderComponent(<Input disabled />);
    const el = container.querySelector("[data-slot='input']") as HTMLInputElement;
    expect(el.disabled).toBe(true);
    unmount();
  });

  it("className 与内置样式合并", () => {
    const { container, unmount } = renderComponent(<Input className="my-input" />);
    const el = container.querySelector("[data-slot='input']")!;
    expect(el.className).toContain("my-input");
    expect(el.className).toContain("h-9");
    unmount();
  });
});
