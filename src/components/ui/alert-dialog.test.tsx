/// <reference lib="dom" />

/**
 * AlertDialog（radix-ui）：Root 用 open 强制展开，Content/Title/Action 经 Portal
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";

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

describe("AlertDialog（确认对话框组件）", () => {
  it("open 时渲染 Content/Title/Description/Action/Cancel", () => {
    const { unmount } = renderComponent(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>此操作不可撤销</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction>删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>,
    );
    expect(document.body.querySelector("[data-slot='alert-dialog-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='alert-dialog-title']")?.textContent).toContain("确认删除");
    expect(document.body.querySelector("[data-slot='alert-dialog-description']")?.textContent).toContain(
      "此操作不可撤销",
    );
    expect(document.body.querySelector("[data-slot='alert-dialog-cancel']")?.textContent).toContain("取消");
    expect(document.body.querySelector("[data-slot='alert-dialog-action']")?.textContent).toContain("删除");
    unmount();
  });

  it("open 时渲染 Overlay 且 Content 带 size 属性", () => {
    const { unmount } = renderComponent(
      <AlertDialog open>
        <AlertDialogContent size="sm">
          <AlertDialogTitle>小尺寸</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    expect(document.body.querySelector("[data-slot='alert-dialog-overlay']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='alert-dialog-content']")?.getAttribute("data-size")).toBe("sm");
    unmount();
  });

  it("未 open 时不渲染 content", () => {
    const { unmount } = renderComponent(
      <AlertDialog>
        <AlertDialogContent>
          <AlertDialogTitle>标题</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    expect(document.body.querySelector("[data-slot='alert-dialog-content']")).toBeNull();
    unmount();
  });

  it("AlertDialogTrigger 渲染触发按钮", () => {
    const { container, unmount } = renderComponent(
      <AlertDialog>
        <AlertDialogTrigger>删除账号</AlertDialogTrigger>
      </AlertDialog>,
    );
    const trigger = container.querySelector("[data-slot='alert-dialog-trigger']");
    expect(trigger).not.toBeNull();
    expect(trigger!.textContent).toBe("删除账号");
    unmount();
  });

  it("AlertDialogMedia 渲染图标容器并合并 className", () => {
    const { unmount } = renderComponent(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogMedia className="custom-media">
            <span data-testid="media-icon">!</span>
          </AlertDialogMedia>
          <AlertDialogTitle>标题</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const media = document.body.querySelector("[data-slot='alert-dialog-media']");
    expect(media).not.toBeNull();
    expect(media!.className).toContain("custom-media");
    expect(media!.textContent).toBe("!");
    unmount();
  });
});
