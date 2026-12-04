/// <reference lib="dom" />
import { describe, it, expect, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { createRoot } from "react-dom/client";

import { Checkbox } from "./checkbox";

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

describe("Checkbox", () => {
  it("渲染 checkbox 与 indicator，checked 状态映射 data-state", () => {
    const { container, unmount } = renderComponent(<Checkbox checked onCheckedChange={() => {}} />);
    const root = container.querySelector("[data-slot='checkbox']");
    expect(root).not.toBeNull();
    expect(root!.getAttribute("data-state")).toBe("checked");
    expect(container.querySelector("[data-slot='checkbox-indicator']")).not.toBeNull();
    unmount();
  });

  it("未选中时 data-state=unchecked", () => {
    const { container, unmount } = renderComponent(<Checkbox />);
    const root = container.querySelector("[data-slot='checkbox']")!;
    expect(root.getAttribute("data-state")).toBe("unchecked");
    unmount();
  });

  it("点击触发 onCheckedChange", () => {
    const onCheckedChange = mock(() => {});
    const { container, unmount } = renderComponent(<Checkbox onCheckedChange={onCheckedChange} />);
    const root = container.querySelector("[data-slot='checkbox']") as HTMLElement;
    act(() => {
      root.click();
    });
    expect(onCheckedChange).toHaveBeenCalledWith(true);
    unmount();
  });
});
