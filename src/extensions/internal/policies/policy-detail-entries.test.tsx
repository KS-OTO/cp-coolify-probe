/// <reference lib="dom" />

/**
 * A14 条目区容器测试：失败保留列表与游标、可重试提示。
 *
 * 用户故事：筛选或翻页偶发失败时，管理员不应丢掉已看到的一页条目，
 * 也不应拿到半页错位数据；提示可重试即可。
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import type { Formatter, PolicyDetailContent } from "./policy-detail-sections";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const ENTRY = {
  entryId: "ent_1",
  kind: "blacklist",
  entryType: "domain",
  pattern: "example.com",
  rawPattern: "example.com",
  origin: "user",
  sourceId: null,
  note: null,
  category: null,
  enabled: true,
  deletedAt: null,
  updatedAt: "2026-11-20T02:00:00.000Z",
};

const COUNTS = { activeEntries: 1, deletedEntries: 0, blacklist: 1, whitelist: 0, fromSource: 0 };

const mockListEntries = mock(async (_input: unknown) => ({
  items: [ENTRY],
  nextCursor: null as string | null,
}));
const mockToastError = mock((_error: unknown, _fallback: string) => {});

mock.module("@/lib/api/client", () => ({
  client: { policiesAdmin: { listEntries: mockListEntries } },
}));

mock.module("@/lib/ui/toast-error", () => ({ toastError: mockToastError }));

// next/link 桩：App Router 外渲染真实 Link 会抛错，这里只透出 href
mock.module("next/link", () => ({
  default: (props: { href?: string; children?: React.ReactNode }) =>
    React.createElement("a", { href: String(props.href) }, props.children),
}));

/** 字典桩：用键名当文案，断言即校验「哪个键被渲染」 */
const content = new Proxy({} as PolicyDetailContent, {
  get: (_target, key: string) => ({ value: key }),
});

/** 格式化器桩 */
const format = {
  formatDate: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
  formatNumber: (value: number) => String(value),
  formatRelativeTime: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
} as unknown as Formatter;

// 桩必须先注册，故组件在桩之后就绪后再动态导入
const { PolicyEntriesPanel } = await import("./policy-detail-entries");

let container: HTMLDivElement | null = null;
let unmount: (() => void) | null = null;

/** 挂载条目区 */
function render() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      React.createElement(PolicyEntriesPanel, {
        policyId: "pol_demo01",
        counts: COUNTS,
        content,
        format,
        errorText: "errEntriesLoad",
      }),
    );
  });
  container = host;
  unmount = () => {
    act(() => root.unmount());
    document.body.removeChild(host);
  };
}

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** 按文案找按钮 */
const buttonWith = (scope: ParentNode, text: string) =>
  Array.from(scope.querySelectorAll("button")).find((button) => button.textContent?.includes(text));

/** 受控 select 换值（React 需先走原型 setter 再派发 change） */
function selectValue(element: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(element, value);
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  mockListEntries.mockClear();
  mockToastError.mockClear();
  mockListEntries.mockResolvedValue({ items: [ENTRY], nextCursor: null });
});

afterEach(() => {
  unmount?.();
  unmount = null;
  container = null;
  document.body.innerHTML = "";
});

describe("A14 条目区", () => {
  it("首屏拉第一页：不带 kind/游标，含墓碑默认关闭", async () => {
    render();
    await flush();

    expect(mockListEntries).toHaveBeenCalledTimes(1);
    const input = mockListEntries.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(input).toMatchObject({ policyId: "pol_demo01", includeDeleted: false, limit: 20 });
    expect(input).not.toHaveProperty("cursor");
    expect(container?.querySelectorAll("tbody tr")).toHaveLength(1);
  });

  it("筛选失败保留原列表与游标，重试沿用同一游标", async () => {
    mockListEntries.mockResolvedValueOnce({ items: [ENTRY], nextCursor: "cursor_1" });
    render();
    await flush();

    mockListEntries.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const enabledSelect = Array.from(container!.querySelectorAll("select"))[2];
    act(() => selectValue(enabledSelect!, "enabled"));
    await flush();

    // 列表未被清空，错误只走 toast
    expect(container?.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockToastError.mock.calls[0]?.[1]).toBe("errEntriesLoad");

    // 游标回滚到筛选前，加载更多仍从同一游标继续
    act(() => buttonWith(container!, "loadMore")?.click());
    await flush();
    const retryInput = mockListEntries.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(retryInput).toMatchObject({ cursor: "cursor_1", enabled: true });
  });

  it("加载更多失败保留游标并提示可重试", async () => {
    mockListEntries.mockResolvedValueOnce({ items: [ENTRY], nextCursor: "cursor_1" });
    render();
    await flush();

    mockListEntries.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    act(() => buttonWith(container!, "loadMore")?.click());
    await flush();

    expect(container?.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(mockToastError).toHaveBeenCalledTimes(1);

    act(() => buttonWith(container!, "loadMore")?.click());
    await flush();
    const retryInput = mockListEntries.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(retryInput).toMatchObject({ cursor: "cursor_1" });
  });

  it("切换类型筛选回到第一页并带 kind", async () => {
    mockListEntries.mockResolvedValueOnce({ items: [ENTRY], nextCursor: "cursor_1" });
    render();
    await flush();

    act(() => buttonWith(container!, "kindBlacklist")?.click());
    await flush();

    const input = mockListEntries.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(input).toMatchObject({ kind: "blacklist" });
    expect(input).not.toHaveProperty("cursor");
  });
});
