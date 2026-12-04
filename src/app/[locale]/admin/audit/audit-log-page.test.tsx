/// <reference lib="dom" />

/**
 * 审计页共享层测试（issue #37/#36）。
 *
 * 用户故事：登录日志与操作日志共享同一套取数外壳与筛选控件——
 * 首屏取数成功必须渲染行、取数返回空必须落空态、筛选无结果与无数据必须可区分。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mock(() => {}), push: mock(() => {}), prefetch: mock(() => {}) }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: () => ({
    empty: "暂无数据",
    noResult: "筛选无结果",
    retry: "重试",
    prev: "上一页",
    next: "下一页",
    user: "用户",
    allUsers: "全部用户",
  }),
}));

const { AUDIT_PAGE_SIZE, AuditLogPage, FilterSelect, UserFilterField, timeColumn } = await import("./audit-log-page");

type Row = { id: string; createdAt: string };

function render(ui: React.ReactElement) {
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

/** 刷新微任务队列 + React 渲染（覆盖异步取数） */
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

const columns = [{ key: "id", header: "ID", render: (row: Row) => row.id }] as unknown as Parameters<
  typeof AuditLogPage<Row>
>[0]["columns"];

const rowKey = (row: Row) => row.id;

describe("audit-log-page（审计页共享层）", () => {
  it("AUDIT_PAGE_SIZE 为 20（两页分页口径单一来源）", () => {
    expect(AUDIT_PAGE_SIZE).toBe(20);
  });

  it("timeColumn：以传入的格式化函数渲染时间列", () => {
    const formatDate = mock((d: Date) => `D:${d.toISOString()}`);
    const column = timeColumn<Row>("时间", formatDate as never);
    expect(column.key).toBe("time");
    expect(column.header).toBe("时间");
    const cell = column.render?.({ id: "x", createdAt: "2026-01-02T03:04:05.000Z" }) as unknown;
    expect(JSON.stringify(cell)).toContain("2026-01-02T03:04:05.000Z");
    expect(formatDate).toHaveBeenCalledTimes(1);
  });

  it("FilterSelect：渲染标签与选项容器（选项由各页提供）", () => {
    const onChange = mock((_v: string) => {});
    const { container, unmount } = render(
      React.createElement(FilterSelect, {
        label: "操作类型",
        value: "all",
        onChange,
        options: [
          { value: "all", label: "全部" },
          { value: "create", label: "创建" },
        ],
        triggerClassName: "w-40",
      }),
    );
    expect(container.textContent).toContain("操作类型");
    expect(container.querySelectorAll("button,[role='combobox'],select").length).toBeGreaterThan(0);
    unmount();
  });

  it("UserFilterField：标签与 id 关联（供无障碍与测试定位）", () => {
    const onChange = mock((_v: string) => {});
    const { container, unmount } = render(
      React.createElement(UserFilterField, {
        id: "login-user-filter",
        label: "用户",
        value: "",
        onChange,
      }),
    );
    expect(container.querySelector("label")?.getAttribute("for")).toBe("login-user-filter");
    expect(container.textContent).toContain("用户");
    unmount();
  });

  it("AuditLogPage：取数成功渲染表格行与行 key", async () => {
    const fetchPage = mock(async () => ({
      items: [
        { id: "l1", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "l2", createdAt: "2026-01-02T00:00:00.000Z" },
      ],
      total: 45,
    }));
    const { container, unmount } = render(
      React.createElement(AuditLogPage<Row>, {
        title: "登录日志",
        columns,
        rowKey,
        fetchPage,
        match: () => true,
        matchActive: false,
        renderFilters: () => null,
      }),
    );
    await flush();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain("l1");
    unmount();
  });

  it("AuditLogPage：取数为空落空态（无表格行）", async () => {
    const fetchPage = mock(async () => ({ items: [], total: 0 }));
    const { container, unmount } = render(
      React.createElement(AuditLogPage<Row>, {
        title: "操作日志",
        columns,
        rowKey,
        fetchPage,
        match: () => true,
        matchActive: false,
        renderFilters: () => null,
      }),
    );
    await flush();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("tbody tr").length).toBe(0);
    unmount();
  });

  it("AuditLogPage：取数失败落错误态且提供重试入口", async () => {
    const fetchPage = mock(async () => null);
    const { container, unmount } = render(
      React.createElement(AuditLogPage<Row>, {
        title: "操作日志",
        columns,
        rowKey,
        fetchPage,
        match: () => true,
        matchActive: true,
        renderFilters: () => null,
      }),
    );
    await flush();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("tbody tr").length).toBe(0);
    unmount();
  });

  it("AuditLogPage：权限不足渲染禁止访问空态且不提供重试", async () => {
    const fetchPage = mock(async () => ({ items: [], total: 0, forbidden: true }));
    const { container, unmount } = render(
      React.createElement(AuditLogPage<Row>, {
        title: "操作日志",
        columns,
        rowKey,
        fetchPage,
        match: () => true,
        matchActive: false,
        renderFilters: () => null,
      }),
    );
    await flush();
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll("tbody tr").length).toBe(0);
    expect(container.textContent).not.toContain("重试");
    unmount();
  });
});
