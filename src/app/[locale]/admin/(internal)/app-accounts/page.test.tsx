/// <reference lib="dom" />

/**
 * A12 路由页薄包装测试：把 URL `[accountId]` 之外的路由段透传给视图。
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

import { createRoot } from "react-dom/client";

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(""),
  useParams: () => ({ locale: "zh-CN" }),
  usePathname: () => "/admin/app-accounts",
}));

mock.module("@/extensions/internal/app-accounts/admin-view", () => ({
  AppAccountsView: () => React.createElement("div", { "data-testid": "app-accounts-view" }, "view"),
}));

const Page = (await import("./page")).default;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("A12 路由页", () => {
  it("渲染列表视图且不额外包裹数据层", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(Page)));
    expect(container.querySelector('[data-testid="app-accounts-view"]')).not.toBeNull();
    act(() => root.unmount());
  });
});
