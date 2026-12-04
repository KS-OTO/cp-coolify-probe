/// <reference lib="dom" />

/**
 * 列表筛选 URL 同步测试：默认值回落、缺省键省略、写回用本地化路径。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockReplace = mock((_url: string, _options?: { scroll?: boolean }) => {});
const searchParamsState = new Map<string, string>();

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mock(() => {}), prefetch: mock(() => {}) }),
  useSearchParams: () => ({ get: (key: string) => searchParamsState.get(key) ?? null }),
}));
mock.module("next-intlayer", () => ({ useLocale: () => ({ locale: "zh-CN" }) }));
mock.module("intlayer", () => ({
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

const { filtersFromSearchParams, filtersToSearchParams, useUrlFilters } = await import("./use-url-filters");

const DEFAULTS = { page: "1", search: "" };

/** 最近一次渲染的 hook 状态（由探针在 effect 中回填，避免渲染期副作用） */
let captured: { filters: Record<string, string>; apply: (patch: Record<string, string>) => void } = {
  filters: {},
  apply: () => {},
};

function Probe(): React.ReactElement {
  const state = useUrlFilters("/admin/roles", DEFAULTS);
  React.useEffect(() => {
    captured = state;
  });
  return React.createElement("span", { "data-testid": "page" }, state.filters.page);
}

function renderProbe() {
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

beforeEach(() => {
  searchParamsState.clear();
  mockReplace.mockClear();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("filtersFromSearchParams / filtersToSearchParams", () => {
  it("缺省时回落 defaults，忽略非白名单键", () => {
    const params = { get: (key: string) => (key === "evil" ? "1" : null) };
    expect(filtersFromSearchParams(params, DEFAULTS)).toEqual(DEFAULTS);
  });

  it("读取白名单键并忽略空串", () => {
    const params = {
      get: (key: string) => (key === "page" ? "3" : key === "search" ? "" : null),
    };
    expect(filtersFromSearchParams(params, DEFAULTS)).toEqual({ page: "3", search: "" });
  });

  it("序列化时省略缺省值", () => {
    expect(filtersToSearchParams({ page: "1", search: "" }, DEFAULTS)).toBe("");
    expect(filtersToSearchParams({ page: "2", search: "角色" }, DEFAULTS)).toBe("page=2&search=%E8%A7%92%E8%89%B2");
  });
});

describe("useUrlFilters", () => {
  it("初值来自 URL", () => {
    searchParamsState.set("page", "4");
    const { container, unmount } = renderProbe();
    expect(captured.filters.page).toBe("4");
    expect(container.textContent).toBe("4");
    unmount();
  });

  it("apply 更新状态并按本地化路径写回（省略缺省键）", () => {
    const { container, unmount } = renderProbe();
    act(() => {
      captured.apply({ page: "2" });
    });
    expect(captured.filters.page).toBe("2");
    expect(mockReplace).toHaveBeenCalledWith("/zh-CN/admin/roles?page=2", { scroll: false });
    act(() => {
      captured.apply({ page: "1" });
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/zh-CN/admin/roles", { scroll: false });
    unmount();
    container.remove();
  });

  it("apply 合并多个键并忽略 undefined", () => {
    const { unmount } = renderProbe();
    act(() => {
      captured.apply({ page: "2", search: "abc" });
    });
    expect(captured.filters).toEqual({ page: "2", search: "abc" });
    act(() => {
      captured.apply({ search: undefined as unknown as string });
    });
    expect(captured.filters).toEqual({ page: "2", search: "abc" });
    unmount();
  });
});
