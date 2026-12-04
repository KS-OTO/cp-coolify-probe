/// <reference lib="dom" />
import { afterEach, describe, expect, it } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import type { SortingState } from "@tanstack/react-table";

import { createRoot, type Root } from "react-dom/client";

import { type ServerTableState, useServerTableState } from "./server-table-state";

/** 测试采集容器（属性写入，规避 render 期外部变量重赋值） */
const bag: { api?: ServerTableState } = {};

function Harness({ pageSize, initialSorting }: { pageSize: number; initialSorting: SortingState }) {
  const state = useServerTableState({ pageSize, initialSorting });
  // 测试采集 seam：render 期捕获 hook API 供外部驱动（测试桩豁免 react/immutability）
  // oxlint-disable-next-line react/immutability
  bag.api = state;
  return (
    <div data-testid="out">
      {JSON.stringify({
        columnFilters: state.columnFilters,
        globalFilter: state.globalFilter,
        pagination: state.pagination,
        sorting: state.sorting,
      })}
    </div>
  );
}

let container: HTMLDivElement | undefined;
let root: Root | undefined;

interface Snapshot {
  columnFilters: unknown[];
  globalFilter: string;
  pagination: { pageIndex: number; pageSize: number };
  sorting: unknown[];
}

function snapshot(): Snapshot {
  return JSON.parse(container?.querySelector('[data-testid="out"]')?.textContent ?? "{}") as Snapshot;
}

function mount(pageSize: number, initialSorting: SortingState = []) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness pageSize={pageSize} initialSorting={initialSorting} />);
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
  delete bag.api;
}

afterEach(unmount);

const initialSorting: SortingState = [{ id: "createdAt", desc: true }];

describe("useServerTableState（服务端表格状态基元）", () => {
  it("初始状态：分页/排序/筛选/全局过滤", () => {
    mount(20, initialSorting);
    expect(snapshot().pagination).toEqual({ pageIndex: 0, pageSize: 20 });
    expect(snapshot().sorting).toEqual(initialSorting);
    expect(snapshot().columnFilters).toEqual([]);
    expect(snapshot().globalFilter).toBe("");
  });

  it("setPagination 支持对象与函数式更新", () => {
    mount(10);
    const api = bag.api;
    expect(api).toBeDefined();
    act(() => {
      api?.setPagination({ pageIndex: 1, pageSize: 10 });
    });
    expect(snapshot().pagination).toEqual({ pageIndex: 1, pageSize: 10 });
    act(() => {
      api?.setPagination((prev) => ({ ...prev, pageIndex: 2 }));
    });
    expect(snapshot().pagination.pageIndex).toBe(2);
  });

  it("全局过滤/列筛选/排序变更时重置回第一页", () => {
    mount(10);
    const api = bag.api;
    expect(api).toBeDefined();

    act(() => {
      api?.setPagination({ pageIndex: 3, pageSize: 10 });
    });
    act(() => {
      api?.atoms.globalFilter.set("q");
    });
    expect(snapshot().globalFilter).toBe("q");
    expect(snapshot().pagination.pageIndex).toBe(0);

    act(() => {
      api?.setPagination({ pageIndex: 3, pageSize: 10 });
    });
    act(() => {
      api?.atoms.columnFilters.set([{ id: "status", value: "active" }]);
    });
    expect(snapshot().columnFilters).toEqual([{ id: "status", value: "active" }]);
    expect(snapshot().pagination.pageIndex).toBe(0);

    act(() => {
      api?.setPagination({ pageIndex: 3, pageSize: 10 });
    });
    act(() => {
      api?.atoms.sorting.set([{ id: "name", desc: false }]);
    });
    expect(snapshot().sorting).toEqual([{ id: "name", desc: false }]);
    expect(snapshot().pagination.pageIndex).toBe(0);
  });

  it("已在第一页时过滤变更不产生额外分页写入", () => {
    mount(10);
    act(() => {
      bag.api?.atoms.globalFilter.set("x");
    });
    expect(snapshot().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
  });
});
