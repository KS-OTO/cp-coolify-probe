/// <reference lib="dom" />

/**
 * A13 路由页薄包装测试：`[accountId]` 路由段透传给详情视图。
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

const seen: string[] = [];

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(""),
  useParams: () => ({ accountId: "acc_demo01" }),
  usePathname: () => "/admin/app-accounts/acc_demo01",
}));

mock.module("@/extensions/internal/app-accounts/account-detail-view", () => ({
  AccountDetailView: ({ accountId }: { accountId: string }) => {
    seen.push(accountId);
    return React.createElement("div", { "data-testid": "account-detail-view" }, accountId);
  },
}));

const Page = (await import("./page")).default;

afterEach(() => {
  seen.length = 0;
  document.body.innerHTML = "";
});

describe("A13 路由页", () => {
  it("把 URL 上的 accountId 透传给详情视图", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(Page)));
    expect(seen).toEqual(["acc_demo01"]);
    expect(container.textContent).toBe("acc_demo01");
    act(() => root.unmount());
  });
});
