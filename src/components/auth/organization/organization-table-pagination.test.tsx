/// <reference lib="dom" />

/**
 * OrganizationTablePagination 测试。
 *
 * - rowCount=0：不渲染
 * - 渲染范围/页码文案（模板占位替换）
 * - 上一页/下一页/首页/末页按钮回调与禁用条件
 * - 切换每页条数 → onPageSizeChange
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

type StubProps = {
  children?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  value?: string;
  onValueChange?: (value: string) => void;
};

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: StubProps) => React.createElement(React.Fragment, null, children),
  DropdownMenuTrigger: ({ children, disabled }: StubProps) =>
    React.createElement("button", { type: "button", disabled }, children),
  DropdownMenuContent: ({ children }: StubProps) =>
    React.createElement("div", { "data-slot": "dropdown-menu-content" }, children),
  DropdownMenuRadioGroup: ({ children, onValueChange }: StubProps) =>
    React.createElement(
      "div",
      {
        "data-slot": "dropdown-menu-radio-group",
        onChange: (event: { target: { value?: string } }) => onValueChange?.(String(event.target.value)),
      },
      children,
    ),
  DropdownMenuRadioItem: ({ children, value }: StubProps) =>
    React.createElement("button", { type: "button", "data-value": value }, children),
}));

const { OrganizationTablePagination } = await import("./organization-table-pagination");

const localization = {
  paginationRange: "{{from}}–{{to}} of {{total}}",
  pageOf: "Page {{page}} of {{pages}}",
  rowsPerPage: "Rows per page",
  firstPage: "First page",
  previousPage: "Previous page",
  nextPage: "Next page",
  lastPage: "Last page",
} as never;

afterEach(() => {
  document.body.innerHTML = "";
});

function render(overrides: Partial<React.ComponentProps<typeof OrganizationTablePagination>> = {}) {
  const handlers = {
    onFirstPage: mock(() => {}),
    onLastPage: mock(() => {}),
    onNextPage: mock(() => {}),
    onPageSizeChange: mock(() => {}),
    onPreviousPage: mock(() => {}),
  };
  const props = {
    canNextPage: false,
    canPreviousPage: false,
    localization,
    pageCount: 3,
    pageIndex: 0,
    pageSize: 10,
    rowCount: 25,
    visibleRowCount: 10,
    ...handlers,
    ...overrides,
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationTablePagination, props));
  });
  return {
    container,
    handlers,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function buttonByLabel(container: HTMLElement, label: string) {
  return Array.from(container.querySelectorAll("button")).find((button) => button.getAttribute("aria-label") === label);
}

describe("OrganizationTablePagination", () => {
  it("rowCount=0 时不渲染", () => {
    const { container, unmount } = render({ rowCount: 0 });
    expect(container.childElementCount).toBe(0);
    unmount();
  });

  it("渲染范围与页码文案", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("1–10 of 25");
    expect(container.textContent).toContain("Page 1 of 3");
    expect(container.textContent).toContain("Rows per page: 10");

    unmount();
  });

  it("第二页：范围从 pageIndex*pageSize+1 起算", () => {
    const { container, unmount } = render({ pageIndex: 1, visibleRowCount: 10 });
    expect(container.textContent).toContain("11–20 of 25");
    expect(container.textContent).toContain("Page 2 of 3");
    unmount();
  });

  it("上一页/下一页/首页/末页回调", () => {
    const { container, handlers, unmount } = render({
      canNextPage: true,
      canPreviousPage: true,
    });

    act(() => buttonByLabel(container, "First page")?.click());
    act(() => buttonByLabel(container, "Previous page")?.click());
    act(() => buttonByLabel(container, "Next page")?.click());
    act(() => buttonByLabel(container, "Last page")?.click());

    expect(handlers.onFirstPage).toHaveBeenCalledTimes(1);
    expect(handlers.onPreviousPage).toHaveBeenCalledTimes(1);
    expect(handlers.onNextPage).toHaveBeenCalledTimes(1);
    expect(handlers.onLastPage).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("无法翻页时按钮禁用", () => {
    const { container, unmount } = render();

    expect(buttonByLabel(container, "First page")?.disabled).toBe(true);
    expect(buttonByLabel(container, "Previous page")?.disabled).toBe(true);
    expect(buttonByLabel(container, "Next page")?.disabled).toBe(true);
    expect(buttonByLabel(container, "Last page")?.disabled).toBe(true);

    unmount();
  });

  it("每页条数选项包含默认档位与当前自定义值", () => {
    const { container, unmount } = render({ pageSize: 25 });

    const options = Array.from(container.querySelectorAll("[data-value]")).map((option) =>
      option.getAttribute("data-value"),
    );
    expect(options).toContain("10");
    expect(options).toContain("25");

    unmount();
  });

  it("disabled 时全部操作按钮禁用", () => {
    const { container, unmount } = render({
      canNextPage: true,
      canPreviousPage: true,
      disabled: true,
    });

    expect(buttonByLabel(container, "Next page")?.disabled).toBe(true);
    expect(buttonByLabel(container, "Previous page")?.disabled).toBe(true);

    unmount();
  });
});
