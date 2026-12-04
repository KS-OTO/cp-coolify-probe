/// <reference lib="dom" />
/**
 * DropdownMenu（radix-ui）：Root 用 open 强制展开，Content/Item 经 Portal
 * 渲染到 document.body，故用 document.body 断言 data-slot。
 *
 * 用户故事：作为后台用户，我希望下拉菜单展开后能呈现分组、复选、单选与子菜单等
 * 条目形态，并看到禁用/危险变体的可观察状态；只有点击（选中）后才触发对应回调，
 * 禁用条目绝不触发——避免误触破坏性操作。
 */
import { afterEach, describe, it, expect, mock } from "bun:test";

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
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";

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

/** 查询 Portal 渲染到 document.body 的菜单内容 */
function bodyEl(slot: string): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`[data-slot='${slot}']`);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("DropdownMenu（下拉菜单组件）", () => {
  it("open 时渲染 Content/Label/Item/Separator", () => {
    const { unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>菜单</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>操作</DropdownMenuLabel>
          <DropdownMenuItem>编辑</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive">删除</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(document.body.querySelector("[data-slot='dropdown-menu-content']")).not.toBeNull();
    expect(document.body.querySelector("[data-slot='dropdown-menu-label']")?.textContent).toContain("操作");
    const items = document.body.querySelectorAll("[data-slot='dropdown-menu-item']");
    expect(items.length).toBe(2);
    expect(items[0]?.textContent).toContain("编辑");
    expect(items[1]?.getAttribute("data-variant")).toBe("destructive");
    expect(document.body.querySelector("[data-slot='dropdown-menu-separator']")).not.toBeNull();
    unmount();
  });

  it("未 open 时不渲染 content", () => {
    const { unmount } = renderComponent(
      <DropdownMenu>
        <DropdownMenuTrigger>菜单</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>编辑</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    expect(document.body.querySelector("[data-slot='dropdown-menu-content']")).toBeNull();
    unmount();
  });

  it("Trigger/Portal 就地渲染，分组 + inset 条目 + 快捷键提示保留可观察标记", () => {
    const { container, unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>菜单</DropdownMenuTrigger>
        <DropdownMenuPortal>
          <span data-testid="portal-child">portal</span>
        </DropdownMenuPortal>
        <DropdownMenuContent sideOffset={8}>
          <DropdownMenuGroup>
            <DropdownMenuLabel inset>账户</DropdownMenuLabel>
            <DropdownMenuItem inset>
              个人资料
              <DropdownMenuShortcut>⇧⌘P</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    expect(container.querySelector("[data-slot='dropdown-menu-trigger']")?.textContent).toContain("菜单");
    expect(document.body.querySelector("[data-testid='portal-child']")).not.toBeNull();
    expect(bodyEl("dropdown-menu-group")).not.toBeNull();

    const label = bodyEl("dropdown-menu-label");
    expect(label?.getAttribute("data-inset")).toBe("true");
    const item = bodyEl("dropdown-menu-item");
    expect(item?.getAttribute("data-inset")).toBe("true");
    expect(bodyEl("dropdown-menu-shortcut")?.textContent).toBe("⇧⌘P");
    unmount();
  });

  it("CheckboxItem 按受控 checked 呈现勾选指示器", () => {
    const { unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>视图</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked>显示侧栏</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem>显示状态栏</DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const boxes = document.body.querySelectorAll<HTMLElement>("[data-slot='dropdown-menu-checkbox-item']");
    expect(boxes.length).toBe(2);
    expect(boxes[0]?.getAttribute("aria-checked")).toBe("true");
    expect(boxes[1]?.getAttribute("aria-checked")).toBe("false");
    // 勾选指示器（ItemIndicator）仅在选中项内渲染
    expect(boxes[0]?.querySelector("[role='menuitemcheckbox']")).toBeNull();
    expect(boxes[0]?.textContent).toContain("显示侧栏");
    unmount();
  });

  it("点击未选中的 CheckboxItem 触发 onCheckedChange", () => {
    const onCheckedChange = mock(() => {});
    const { unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>视图</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem onCheckedChange={onCheckedChange}>显示状态栏</DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const box = bodyEl("dropdown-menu-checkbox-item");
    expect(box).not.toBeNull();
    act(() => {
      box?.click();
    });
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("RadioGroup 按 value 呈现选中项，点击其他项触发 onValueChange", () => {
    const onValueChange = mock(() => {});
    const { unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>排序</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value="name" onValueChange={onValueChange}>
            <DropdownMenuRadioItem value="name">按名称</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="size">按大小</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    expect(bodyEl("dropdown-menu-radio-group")).not.toBeNull();
    const radios = document.body.querySelectorAll<HTMLElement>("[data-slot='dropdown-menu-radio-item']");
    expect(radios.length).toBe(2);
    expect(radios[0]?.getAttribute("aria-checked")).toBe("true");
    expect(radios[1]?.getAttribute("aria-checked")).toBe("false");

    act(() => {
      radios[1]?.click();
    });
    expect(onValueChange).toHaveBeenCalledWith("size");
    unmount();
  });

  it("Sub 菜单（含 inset 子触发器）展开后渲染 SubContent", () => {
    const { unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>菜单</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub open>
            <DropdownMenuSubTrigger inset>更多操作</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>导出</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const subTrigger = bodyEl("dropdown-menu-sub-trigger");
    expect(subTrigger?.getAttribute("data-inset")).toBe("true");
    expect(subTrigger?.textContent).toContain("更多操作");

    const subContent = bodyEl("dropdown-menu-sub-content");
    expect(subContent).not.toBeNull();
    expect(subContent?.textContent).toContain("导出");
    unmount();
  });

  it("点击条目触发 onSelect；禁用条目点击不触发", () => {
    const onSelect = mock(() => {});
    const onDisabledSelect = mock(() => {});
    const { unmount } = renderComponent(
      <DropdownMenu open>
        <DropdownMenuTrigger>菜单</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={onSelect}>编辑</DropdownMenuItem>
          <DropdownMenuItem disabled onSelect={onDisabledSelect}>
            删除
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const items = document.body.querySelectorAll<HTMLElement>("[data-slot='dropdown-menu-item']");
    act(() => {
      items[0]?.click();
    });
    expect(onSelect).toHaveBeenCalledTimes(1);

    act(() => {
      items[1]?.click();
    });
    expect(onDisabledSelect).not.toHaveBeenCalled();
    unmount();
  });
});
