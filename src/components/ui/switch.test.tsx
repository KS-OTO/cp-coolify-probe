/// <reference lib="dom" />
import { describe, it, expect, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Switch } from "./switch";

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

describe("Switch", () => {
  it("渲染 switch 与 thumb，checked 状态映射 data-state", () => {
    const { container, unmount } = renderComponent(<Switch checked onCheckedChange={() => {}} />);
    const root = container.querySelector("[data-slot='switch']");
    expect(root).not.toBeNull();
    expect(root!.getAttribute("data-state")).toBe("checked");
    expect(root!.getAttribute("data-size")).toBe("default");
    expect(container.querySelector("[data-slot='switch-thumb']")).not.toBeNull();
    unmount();
  });

  it("未选中时 data-state=unchecked，size=sm 生效", () => {
    const { container, unmount } = renderComponent(<Switch size="sm" />);
    const root = container.querySelector("[data-slot='switch']")!;
    expect(root.getAttribute("data-state")).toBe("unchecked");
    expect(root.getAttribute("data-size")).toBe("sm");
    unmount();
  });

  it("点击触发 onCheckedChange", () => {
    const onCheckedChange = mock(() => {});
    const { container, unmount } = renderComponent(<Switch onCheckedChange={onCheckedChange} />);
    const root = container.querySelector("[data-slot='switch']") as HTMLElement;
    act(() => {
      root.click();
    });
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    unmount();
  });
});
