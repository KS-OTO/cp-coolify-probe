/// <reference lib="dom" />

/**
 * OrganizationSortableTableHead 测试。
 *
 * - 无 column：渲染普通表头（不可排序）
 * - 有 column 且已按升序排序：aria-sort=ascending、排序序号、点击调用 toggle handler
 * - 降序：aria-sort=descending 且箭头翻转
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import type { Column, RowData } from "@tanstack/react-table";
import { createAtom } from "@tanstack/store";

import { createRoot } from "react-dom/client";

import type { organizationTableFeatures } from "./organization-table";

const { OrganizationSortableTableHead } = await import("./organization-sortable-table-head");

afterEach(() => {
  document.body.innerHTML = "";
});

function render(node: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function makeColumn(sortDirection: "asc" | "desc" | false, sortIndex = 0) {
  const sortingAtom = createAtom<unknown>([]);
  const onClick = mock(() => {});
  const column = {
    table: { atoms: { sorting: sortingAtom } },
    getIsSorted: () => sortDirection,
    getSortIndex: () => sortIndex,
    getToggleSortingHandler: () => onClick,
  } as unknown as Column<typeof organizationTableFeatures, RowData>;

  return { column, onClick };
}

describe("OrganizationSortableTableHead", () => {
  it("无 column：渲染纯文本表头，无按钮", () => {
    const { container, unmount } = render(React.createElement(OrganizationSortableTableHead, null, "Member"));

    expect(container.textContent).toBe("Member");
    expect(container.querySelector("button")).toBeNull();

    unmount();
  });

  it("升序：aria-sort=ascending、显示排序序号，点击触发 toggle", () => {
    const { column, onClick } = makeColumn("asc", 1);
    const { container, unmount } = render(React.createElement(OrganizationSortableTableHead, { column }, "Role"));

    const head = container.querySelector("th");
    expect(head?.getAttribute("aria-sort")).toBe("ascending");
    expect(head?.textContent).toContain("Role");
    expect(head?.textContent).toContain("2");

    act(() => container.querySelector<HTMLButtonElement>("button")?.click());
    expect(onClick).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("降序：aria-sort=descending 且箭头旋转", () => {
    const { column } = makeColumn("desc");
    const { container, unmount } = render(React.createElement(OrganizationSortableTableHead, { column }, "Role"));

    expect(container.querySelector("th")?.getAttribute("aria-sort")).toBe("descending");
    expect(container.querySelector("svg")?.className).toContain("rotate-180");

    unmount();
  });

  it("未排序：aria-sort=none 且不渲染箭头", () => {
    const { column } = makeColumn(false);
    const { container, unmount } = render(React.createElement(OrganizationSortableTableHead, { column }, "Role"));

    expect(container.querySelector("th")?.getAttribute("aria-sort")).toBe("none");
    expect(container.querySelector("svg")).toBeNull();

    unmount();
  });
});
