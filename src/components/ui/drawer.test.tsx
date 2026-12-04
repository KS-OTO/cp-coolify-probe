/// <reference lib="dom" />

/**
 * Drawer（Base UI）：Root 用 open 受控展开，Popup 经 Portal 渲染到
 * document.body；断言 data-slot / data-swipe-axis 与无障碍属性。
 */
import { describe, expect, it, mock } from "bun:test";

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
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "./drawer";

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
    rerender: (next: React.ReactElement) => {
      act(() => {
        root.render(next);
      });
    },
  };
}

describe("Drawer（抽屉组件）", () => {
  it("open 时渲染 popup/content/header/title/description 与底部 footer", () => {
    const { unmount } = renderComponent(
      <Drawer open swipeDirection="right">
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>详情标题</DrawerTitle>
            <DrawerDescription>详情描述</DrawerDescription>
          </DrawerHeader>
          <div data-slot="drawer-body">字段区</div>
          <DrawerFooter>
            <DrawerClose>关闭</DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>,
    );

    const popup = document.body.querySelector("[data-slot='drawer-popup']");
    expect(popup).not.toBeNull();
    // 右侧抽屉：横向滑动轴（data-swipe-axis=x），供宽度类名定向覆盖
    expect(popup?.getAttribute("data-swipe-axis")).toBe("x");
    expect(document.body.querySelector("[data-slot='drawer-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='drawer-header']")?.textContent).toContain("详情标题");
    expect(document.body.querySelector("[data-slot='drawer-title']")?.textContent).toBe("详情标题");
    expect(document.body.querySelector("[data-slot='drawer-description']")?.textContent).toBe("详情描述");
    expect(document.body.querySelector("[data-slot='drawer-body']")?.textContent).toBe("字段区");
    expect(document.body.querySelector("[data-slot='drawer-footer']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='drawer-close']")?.textContent).toBe("关闭");
    unmount();
  });

  it("纵向抽屉暴露 data-swipe-axis=y，默认标题可见", () => {
    const { unmount } = renderComponent(
      <Drawer open>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>底部抽屉</DrawerTitle>
          </DrawerHeader>
        </DrawerContent>
      </Drawer>,
    );
    expect(document.body.querySelector("[data-slot='drawer-popup']")?.getAttribute("data-swipe-axis")).toBe("y");
    unmount();
  });

  it("showCloseButton 时渲染带 aria-label 的关闭按钮，点击回调 onOpenChange(false)", () => {
    // 仅记录首参：Base UI 第二参是事件详情（含 DOM 事件循环引用），
    // 不要用 toHaveBeenCalledWith 深比较，否则 Bun 匹配器会卡死。
    const changes: boolean[] = [];
    const onOpenChange = mock((open: boolean) => {
      changes.push(open);
    });
    const { unmount } = renderComponent(
      <Drawer open onOpenChange={onOpenChange}>
        <DrawerContent showCloseButton closeLabel="关闭详情">
          <DrawerHeader>
            <DrawerTitle>标题</DrawerTitle>
          </DrawerHeader>
        </DrawerContent>
      </Drawer>,
    );

    const closeButton = document.body.querySelector<HTMLButtonElement>("[data-slot='drawer-close-button']");
    expect(closeButton).not.toBeNull();
    expect(closeButton?.getAttribute("aria-label")).toBe("关闭详情");
    // 图标关闭按钮的可见文案仅为 sr-only 兜底
    expect(closeButton?.querySelector(".sr-only")?.textContent).toBe("关闭详情");

    act(() => {
      closeButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(changes).toEqual([false]);
    unmount();
  });

  it("默认不渲染图标关闭按钮（由 Footer 的 DrawerClose 承担）", () => {
    const { unmount } = renderComponent(
      <Drawer open>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>标题</DrawerTitle>
          </DrawerHeader>
        </DrawerContent>
      </Drawer>,
    );
    expect(document.body.querySelector("[data-slot='drawer-close-button']")).toBeNull();
    unmount();
  });

  it("Dialog 语义：popup 为 role=dialog 并以 title/description 关联", () => {
    const { unmount } = renderComponent(
      <Drawer open>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>审计详情</DrawerTitle>
            <DrawerDescription>查看完整字段</DrawerDescription>
          </DrawerHeader>
        </DrawerContent>
      </Drawer>,
    );

    const dialog = document.body.querySelector("[role='dialog']");
    expect(dialog).not.toBeNull();
    const titleId = dialog?.getAttribute("aria-labelledby");
    const descriptionId = dialog?.getAttribute("aria-describedby");
    expect(titleId).toBeTruthy();
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(titleId ?? "")?.textContent).toBe("审计详情");
    expect(document.getElementById(descriptionId ?? "")?.textContent).toBe("查看完整字段");
    unmount();
  });

  it("DrawerTrigger 渲染可点击触发元素", () => {
    const { container, unmount } = renderComponent(
      <Drawer>
        <DrawerTrigger>打开抽屉</DrawerTrigger>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>抽屉</DrawerTitle>
          </DrawerHeader>
        </DrawerContent>
      </Drawer>,
    );
    const trigger = container.querySelector("[data-slot='drawer-trigger']");
    expect(trigger?.textContent).toBe("打开抽屉");
    // 未受控打开时不渲染 popup
    expect(document.body.querySelector("[data-slot='drawer-popup']")).toBeNull();
    unmount();
  });
});
