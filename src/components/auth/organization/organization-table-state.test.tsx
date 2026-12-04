/// <reference lib="dom" />

/**
 * useOrganizationTableState 测试。
 *
 * - 默认：pageIndex=0 / pageSize=默认值，ready 在挂载后为 true
 * - URL 恢复：page/pageSize/sort/search 参数还原为表格状态
 * - 排序与筛选变更回到首页；分页变更清空行选择
 * - 列可见性从 localStorage 恢复，并受 allowedColumnIds 白名单约束
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { serializeTableColumnVisibility } from "@better-auth-ui/core";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useEffect } from "react";

import { createRoot } from "react-dom/client";

const { ORGANIZATION_TABLE_PAGE_SIZE_OPTIONS, useOrganizationTableState } = await import("./organization-table-state");

type TableState = ReturnType<typeof useOrganizationTableState>;

let latest: TableState | undefined;

function Probe() {
  const state = useOrganizationTableState("probe", 20, ["role", "teams"]);
  // react-hooks 规则要求渲染期只读：状态在 effect 中导出给断言
  useEffect(() => {
    latest = state;
  });
  return React.createElement("div", { "data-ready": String(state.ready) });
}

function mount() {
  latest = undefined;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(Probe));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function state(): TableState {
  if (!latest) throw new Error("table state not mounted");
  return latest;
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  document.body.innerHTML = "";
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("useOrganizationTableState", () => {
  it("默认状态：首页 + 传入的默认页大小，挂载后 ready", () => {
    const { container, unmount } = mount();

    expect(state().pagination).toEqual({ pageIndex: 0, pageSize: 20 });
    expect(state().sorting).toEqual([]);
    expect(state().globalFilter).toBe("");
    expect(container.querySelector("[data-ready]")?.getAttribute("data-ready")).toBe("true");

    unmount();
  });

  it("从 URL 恢复分页/排序/搜索", () => {
    window.history.replaceState({}, "", "/?probe.page=2&probe.pageSize=10&probe.sort=role.asc&probe.search=ada");

    const { unmount } = mount();

    expect(state().pagination).toEqual({ pageIndex: 1, pageSize: 10 });
    expect(state().sorting).toEqual([{ id: "role", desc: false }]);
    expect(state().globalFilter).toBe("ada");

    unmount();
  });

  it("排序变更回到首页并清空选择", () => {
    window.history.replaceState({}, "", "/?probe.page=3");
    const { unmount } = mount();
    expect(state().pagination.pageIndex).toBe(2);

    act(() => {
      state().setRowSelection({ r1: true });
      state().setSorting([{ id: "role", desc: true }]);
    });

    expect(state().pagination.pageIndex).toBe(0);
    expect(state().rowSelection).toEqual({});

    unmount();
  });

  it("翻页清空行选择", () => {
    const { unmount } = mount();

    act(() => {
      state().setRowSelection({ r1: true, r2: true });
      state().setPagination({ pageIndex: 1, pageSize: 20 });
    });

    expect(state().pagination.pageIndex).toBe(1);
    expect(state().rowSelection).toEqual({});

    unmount();
  });

  it("列可见性从 storage 恢复，并过滤白名单外的列", () => {
    window.localStorage.setItem(
      "better-auth-ui:organization-table:probe:columns",
      serializeTableColumnVisibility({ role: false, teams: true, secret: false }),
    );

    const { unmount } = mount();

    expect(state().columnVisibility).toEqual({ role: false, teams: true });

    unmount();
  });

  it("页大小档位为 10/20/50", () => {
    expect([...ORGANIZATION_TABLE_PAGE_SIZE_OPTIONS]).toEqual([10, 20, 50]);
  });
});
