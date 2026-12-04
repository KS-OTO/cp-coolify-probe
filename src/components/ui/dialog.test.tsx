/// <reference lib="dom" />

/**
 * Dialog（radix-ui）：Root 用 open 强制展开，Content/Title/Close 经 Portal
 * 渲染到 document.body，故用 document.body 断言 data-slot。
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
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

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

describe("Dialog（对话框组件）", () => {
  it("open 时渲染 Content/Title/Description 与默认关闭按钮", () => {
    const { unmount } = renderComponent(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>标题</DialogTitle>
            <DialogDescription>描述</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );
    expect(document.body.querySelector("[data-slot='dialog-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='dialog-title']")?.textContent).toContain("标题");
    expect(document.body.querySelector("[data-slot='dialog-description']")?.textContent).toContain("描述");
    // 默认 showCloseButton=true，渲染 radix Close（无 data-slot，断言 sr-only 文本）
    expect(document.body.querySelector("[data-slot='dialog-content'] .sr-only")?.textContent?.trim()).toBe("Close");
    unmount();
  });

  it("showCloseButton=false 时不渲染关闭按钮", () => {
    const { unmount } = renderComponent(
      <Dialog open>
        <DialogContent showCloseButton={false}>
          <DialogTitle>标题</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    expect(document.body.querySelector("[data-slot='dialog-content'] .sr-only")?.textContent?.trim()).toBeUndefined();
    unmount();
  });

  it("未 open 时不渲染 content", () => {
    const { unmount } = renderComponent(
      <Dialog>
        <DialogContent>
          <DialogTitle>标题</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    expect(document.body.querySelector("[data-slot='dialog-content']")).toBeNull();
    unmount();
  });

  it("DialogFooter 默认只渲染 children", () => {
    const { unmount } = renderComponent(
      <Dialog open>
        <DialogContent>
          <DialogTitle>标题</DialogTitle>
          <DialogFooter data-testid="footer">
            <span>脚注</span>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    const footer = document.body.querySelector("[data-slot='dialog-footer']");
    expect(footer).not.toBeNull();
    expect(footer!.textContent).toBe("脚注");
    unmount();
  });

  it("DialogFooter showCloseButton 渲染可关闭的 Close 按钮", () => {
    const { unmount } = renderComponent(
      <Dialog open>
        <DialogContent>
          <DialogTitle>标题</DialogTitle>
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>,
    );
    const closeButton = document.body.querySelector("[data-slot='dialog-footer'] [data-slot='button']");
    expect(closeButton).not.toBeNull();
    expect(closeButton!.textContent).toBe("Close");
    unmount();
  });

  it("DialogPortal 可独立承载内容到 body", () => {
    const { container, unmount } = renderComponent(
      <Dialog open>
        <DialogPortal>
          <div data-testid="ported">已传送</div>
        </DialogPortal>
      </Dialog>,
    );
    expect(document.body.querySelector("[data-testid='ported']")?.textContent).toBe("已传送");
    expect(container.querySelector("[data-testid='ported']")).toBeNull();
    unmount();
  });

  it("DialogTrigger 渲染触发按钮并透传 data-slot", () => {
    const { container, unmount } = renderComponent(
      <Dialog>
        <DialogTrigger>打开</DialogTrigger>
      </Dialog>,
    );
    const trigger = container.querySelector("[data-slot='dialog-trigger']");
    expect(trigger).not.toBeNull();
    expect(trigger!.textContent).toBe("打开");
    unmount();
  });

  it("DialogClose 包裹子元素并透传 data-slot", () => {
    const { container, unmount } = renderComponent(
      <Dialog open>
        <DialogClose data-testid="closer">关闭</DialogClose>
      </Dialog>,
    );
    const closer = container.querySelector("[data-slot='dialog-close']");
    expect(closer).not.toBeNull();
    expect(closer!.getAttribute("data-testid")).toBe("closer");
    expect(closer!.textContent).toBe("关闭");
    unmount();
  });
});
