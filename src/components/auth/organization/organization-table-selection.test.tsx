/// <reference lib="dom" />

/**
 * OrganizationTableSelection 测试。
 *
 * - 全选：全选/部分选中（mixed）状态与 aria-checked
 * - 行选择：读取 rowSelection atom，点击写入 toggle handler
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createAtom } from "@tanstack/store";

import { createRoot } from "react-dom/client";

import type { OrganizationSelectableRow } from "./organization-table-selection";

const { OrganizationTableSelectAll, OrganizationTableSelectRow } = await import("./organization-table-selection");

const localization = { selectAllRows: "Select all rows", selectRow: "Select row" } as never;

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

describe("OrganizationTableSelectAll", () => {
  it("全选状态：aria-checked=true 且回调 true/false", () => {
    const onCheckedChange = mock(() => {});
    const { container, unmount } = render(
      React.createElement(OrganizationTableSelectAll, {
        allSelected: true,
        localization,
        onCheckedChange,
        someSelected: true,
      }),
    );

    const checkbox = container.querySelector<HTMLButtonElement>("button");
    expect(checkbox?.getAttribute("aria-checked")).toBe("true");
    act(() => checkbox?.click());
    expect(onCheckedChange).toHaveBeenCalledWith(false);

    unmount();
  });

  it("部分选中：aria-checked=mixed", () => {
    const { container, unmount } = render(
      React.createElement(OrganizationTableSelectAll, {
        allSelected: false,
        localization,
        onCheckedChange: () => {},
        someSelected: true,
      }),
    );

    expect(container.querySelector("button")?.getAttribute("aria-checked")).toBe("mixed");

    unmount();
  });

  it("disabled：复选框禁用", () => {
    const { container, unmount } = render(
      React.createElement(OrganizationTableSelectAll, {
        allSelected: false,
        disabled: true,
        localization,
        onCheckedChange: () => {},
        someSelected: false,
      }),
    );

    expect(container.querySelector("button")?.disabled).toBe(true);

    unmount();
  });
});

describe("OrganizationTableSelectRow", () => {
  function makeRow(initialSelected: boolean) {
    const selection = createAtom<Record<string, boolean>>(initialSelected ? { r1: true } : {});
    const toggle = mock(() => {});
    const row = {
      id: "r1",
      table: { atoms: { rowSelection: selection } },
      getCanSelect: () => true,
      getToggleSelectedHandler: () => toggle,
    } as unknown as OrganizationSelectableRow<{ id: string }>;

    return { row, selection, toggle };
  }

  it("未选中：点击触发 toggle handler（target.checked=true）", () => {
    const { row, toggle } = makeRow(false);
    const { container, unmount } = render(React.createElement(OrganizationTableSelectRow, { localization, row }));

    const checkbox = container.querySelector<HTMLButtonElement>("button");
    expect(checkbox?.getAttribute("aria-checked")).toBe("false");
    act(() => checkbox?.click());

    expect(toggle).toHaveBeenCalledTimes(1);
    expect(toggle.mock.calls[0]?.[0]).toMatchObject({ target: { checked: true } });

    unmount();
  });

  it("已选中：点击触发 toggle handler（target.checked=false）", () => {
    const { row, toggle } = makeRow(true);
    const { container, unmount } = render(React.createElement(OrganizationTableSelectRow, { localization, row }));

    expect(container.querySelector("button")?.getAttribute("aria-checked")).toBe("true");
    act(() => container.querySelector<HTMLButtonElement>("button")?.click());

    expect(toggle.mock.calls[0]?.[0]).toMatchObject({ target: { checked: false } });

    unmount();
  });

  it("不可选择或 disabled：复选框禁用", () => {
    const { row } = makeRow(false);
    const disabledRow = {
      ...row,
      getCanSelect: () => false,
    } as unknown as OrganizationSelectableRow<{ id: string }>;

    const { container, unmount } = render(
      React.createElement(OrganizationTableSelectRow, {
        disabled: true,
        localization,
        row: disabledRow,
      }),
    );

    expect(container.querySelector("button")?.disabled).toBe(true);

    unmount();
  });
});
