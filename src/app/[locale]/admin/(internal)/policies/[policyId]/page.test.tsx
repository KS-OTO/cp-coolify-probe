/// <reference lib="dom" />

/**
 * A14 路由页薄包装测试：`[policyId]` 路由段透传给详情视图。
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
  useParams: () => ({ policyId: "pol_demo01" }),
  usePathname: () => "/admin/policies/pol_demo01",
}));

mock.module("@/extensions/internal/policies/policy-detail-view", () => ({
  PolicyDetailView: ({ policyId }: { policyId: string }) => {
    seen.push(policyId);
    return React.createElement("div", { "data-testid": "policy-detail-view" }, policyId);
  },
}));

const Page = (await import("./page")).default;

afterEach(() => {
  seen.length = 0;
  document.body.innerHTML = "";
});

describe("A14 路由页", () => {
  it("把 URL 上的 policyId 透传给详情视图", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(Page)));
    expect(seen).toEqual(["pol_demo01"]);
    expect(container.textContent).toBe("pol_demo01");
    act(() => root.unmount());
  });
});
