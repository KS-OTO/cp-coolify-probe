/// <reference lib="dom" />

/**
 * Sheet（radix-ui Dialog 变体）：Root 用 open 强制展开，Content/Title 经
 * Portal 渲染到 document.body；关闭按钮无 data-slot，用 sr-only 文本断言。
 */
import { describe, it, expect } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (q: string) =>
  ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    media: q,
    onchange: null,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./sheet";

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

describe("Sheet（抽屉组件）", () => {
  it("open 时渲染 Content/Header/Title/Description 与默认关闭按钮", () => {
    const { unmount } = renderComponent(
      <Sheet open>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>标题</SheetTitle>
            <SheetDescription>描述</SheetDescription>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );
    expect(document.body.querySelector("[data-slot='sheet-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='sheet-title']")?.textContent).toContain("标题");
    expect(document.body.querySelector("[data-slot='sheet-description']")?.textContent).toContain("描述");
    // 默认 showCloseButton=true → sr-only "Close"
    expect(document.body.querySelector("[data-slot='sheet-content'] .sr-only")?.textContent?.trim()).toBe("Close");
    unmount();
  });

  it("side=left 与 showCloseButton=false 生效", () => {
    const { unmount } = renderComponent(
      <Sheet open>
        <SheetContent side="left" showCloseButton={false}>
          <SheetTitle>标题</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    expect(document.body.querySelector("[data-slot='sheet-content']")?.getAttribute("class")).toContain("left-0");
    expect(document.body.querySelector("[data-slot='sheet-content'] .sr-only")?.textContent?.trim()).toBeUndefined();
    unmount();
  });

  it("未 open 时不渲染 content", () => {
    const { unmount } = renderComponent(
      <Sheet>
        <SheetContent>
          <SheetTitle>标题</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    expect(document.body.querySelector("[data-slot='sheet-content']")).toBeNull();
    unmount();
  });

  it("SheetTrigger 触发按钮与 SheetClose 关闭按钮渲染", () => {
    const { container, unmount } = renderComponent(
      <Sheet open>
        <SheetTrigger>打开抽屉</SheetTrigger>
        <SheetContent>
          <SheetTitle>标题</SheetTitle>
          <SheetClose>关闭</SheetClose>
        </SheetContent>
      </Sheet>,
    );
    expect(container.querySelector("[data-slot='sheet-trigger']")?.textContent).toBe("打开抽屉");
    const close = document.body.querySelector("[data-slot='sheet-close']");
    expect(close).not.toBeNull();
    expect(close!.textContent).toBe("关闭");
    unmount();
  });

  it("SheetFooter 渲染底部操作区并合并 className", () => {
    const { unmount } = renderComponent(
      <Sheet open>
        <SheetContent>
          <SheetTitle>标题</SheetTitle>
          <SheetFooter className="custom-footer">操作</SheetFooter>
        </SheetContent>
      </Sheet>,
    );
    const footer = document.body.querySelector("[data-slot='sheet-footer']");
    expect(footer).not.toBeNull();
    expect(footer!.className).toContain("custom-footer");
    expect(footer!.textContent).toBe("操作");
    unmount();
  });
});
