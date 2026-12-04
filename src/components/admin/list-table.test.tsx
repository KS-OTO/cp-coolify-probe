/// <reference lib="dom" />

/**
 * 列定义驱动表格壳：整行点击（可选）与可排序表头。
 *
 * 断言「可选能力不改变既有调用方」与「行内交互元素不被整行点击劫持」。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot, type Root } from "react-dom/client";

import { ListTable, type ListColumn } from "./list-table";

interface Row {
  id: string;
  name: string;
}

const ROWS: Row[] = [
  { id: "r1", name: "第一行" },
  { id: "r2", name: "第二行" },
];

const COLUMNS: Array<ListColumn<Row>> = [
  { key: "name", header: "名称", render: (row) => row.name },
  {
    key: "action",
    header: "操作",
    align: "right",
    render: (row) => (
      <button type="button" aria-label={`open-${row.id}`}>
        open
      </button>
    ),
  },
];

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
});

describe("ListTable", () => {
  it("未传 onRowClick 时不放大点击区，也不改变行语义", () => {
    const onRowClick = mock((_row: Row) => {});
    const view = render(<ListTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} />);
    const row = view.querySelector("tbody tr") as HTMLTableRowElement;
    expect(row.className).not.toContain("cursor-pointer");
    expect(row.getAttribute("tabindex")).toBeNull();
    act(() => {
      row.click();
    });
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("传入 onRowClick 后整行可点，行内按钮不触发", () => {
    const onRowClick = mock((_row: Row) => {});
    const view = render(<ListTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} onRowClick={onRowClick} />);
    const rows = Array.from(view.querySelectorAll("tbody tr"));
    expect(rows[0]?.className).toContain("cursor-pointer");
    expect(rows[0]?.getAttribute("tabindex")).toBe("0");

    act(() => {
      rows[0]!.click();
    });
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);

    const button = rows[1]!.querySelector("button") as HTMLButtonElement;
    act(() => {
      button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("键盘 Enter/空格在行上触发，在行内控件上不触发", () => {
    const onRowClick = mock((_row: Row) => {});
    const view = render(<ListTable columns={COLUMNS} rows={ROWS} rowKey={(row) => row.id} onRowClick={onRowClick} />);
    const row = view.querySelector("tbody tr") as HTMLTableRowElement;
    act(() => {
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onRowClick).toHaveBeenCalledTimes(1);

    const button = row.querySelector("button") as HTMLButtonElement;
    act(() => {
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onRowClick).toHaveBeenCalledTimes(1);

    act(() => {
      row.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    });
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it("可排序列渲染按钮并标注 aria-sort，点击回传列 key", () => {
    const onSortChange = mock((_key: string) => {});
    const columns: Array<ListColumn<Row>> = [
      { key: "name", header: "名称", sortable: true, render: (row) => row.name },
      { key: "id", header: "ID", render: (row) => row.id },
    ];
    const view = render(
      <ListTable
        columns={columns}
        rows={ROWS}
        rowKey={(row) => row.id}
        sort={{ key: "name", order: "asc" }}
        onSortChange={onSortChange}
      />,
    );
    const heads = Array.from(view.querySelectorAll("thead th"));
    expect(heads[0]?.getAttribute("aria-sort")).toBe("ascending");
    expect(heads[1]?.querySelector("button")).toBeNull();

    const sortButton = heads[0]?.querySelector("button");
    expect(sortButton).toBeTruthy();
    act(() => {
      (sortButton as HTMLButtonElement).click();
    });
    expect(onSortChange).toHaveBeenCalledWith("name");
  });

  it("sortable 但未提供 onSortChange 时降级为静态表头", () => {
    const columns: Array<ListColumn<Row>> = [
      { key: "name", header: "名称", sortable: true, render: (row) => row.name },
    ];
    const view = render(<ListTable columns={columns} rows={ROWS} rowKey={(row) => row.id} />);
    expect(view.querySelector("thead button")).toBeNull();
  });
});
