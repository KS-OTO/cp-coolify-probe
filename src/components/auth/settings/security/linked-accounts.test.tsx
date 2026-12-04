/// <reference lib="dom" />

/**
 * LinkedAccounts 测试。
 *
 * - 渲染已关联账号（排除 credential 提供商）与可关联提供商行
 * - multipleAccountsPerProvider=false 时过滤掉已关联的提供商
 * - 加载中渲染骨架行（数量 = socialProviders 长度）
 * - 无账号且无提供商 → 仅渲染标题（空态）
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const mockUseAuth = mock(() => ({}));
const mockUseListAccounts = mock(() => ({}));

mock.module("@better-auth-ui/react", () => ({
  useAuth: mockUseAuth,
  useListAccounts: mockUseListAccounts,
}));

mock.module("./linked-account", () => ({
  LinkedAccount: (props: { account?: { id: string; providerId: string }; provider: string }) =>
    React.createElement("div", {
      "data-testid": "linked-account-row",
      "data-provider": props.provider,
      "data-account": props.account?.id ?? "",
    }),
}));

const { LinkedAccounts } = await import("./linked-accounts");

function defaultAuth() {
  return {
    authClient: { id: "client" },
    localization: { settings: { linkedAccounts: "关联账号" } },
    socialProviders: ["google", "apple"],
    multipleAccountsPerProvider: true,
  };
}

function renderLinkedAccounts() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(LinkedAccounts));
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

function rows(container: HTMLElement) {
  return Array.from(container.querySelectorAll('[data-testid="linked-account-row"]')).map((el) => ({
    provider: (el as HTMLElement).getAttribute("data-provider"),
    account: (el as HTMLElement).getAttribute("data-account"),
  }));
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseListAccounts.mockReset();
  mockUseAuth.mockReturnValue(defaultAuth());
  mockUseListAccounts.mockReturnValue({
    data: [
      { id: "g1", providerId: "github", accountId: "gh-1" },
      { id: "c1", providerId: "credential", accountId: "acct-1" },
    ],
    isPending: false,
  });
});

describe("LinkedAccounts", () => {
  it("渲染标题、已关联账号行（排除 credential）与可关联提供商行", () => {
    const { container, unmount } = renderLinkedAccounts();
    expect(container.textContent).toContain("关联账号");
    const allRows = rows(container);
    // github（已关联）+ google（可关联）+ apple（可关联）
    expect(allRows.length).toBe(3);
    const githubRow = allRows.find((row) => row.provider === "github");
    expect(githubRow?.account).toBe("g1");
    expect(allRows.some((row) => row.provider === "google" && row.account === "")).toBe(true);
    expect(allRows.some((row) => row.provider === "apple" && row.account === "")).toBe(true);
    unmount();
  });

  it("multipleAccountsPerProvider=false → 已关联的提供商不再出现在可关联列表", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      socialProviders: ["github", "google"],
      multipleAccountsPerProvider: false,
    });
    const { container, unmount } = renderLinkedAccounts();
    const allRows = rows(container);
    expect(allRows.length).toBe(2);
    const githubRows = allRows.filter((row) => row.provider === "github");
    expect(githubRows.length).toBe(1);
    expect(githubRows[0]?.account).toBe("g1");
    unmount();
  });

  it("加载中 → 渲染骨架行（数量 = socialProviders 长度）且无账号行", () => {
    mockUseListAccounts.mockReturnValue({ data: undefined, isPending: true });
    const { container, unmount } = renderLinkedAccounts();
    expect(rows(container).length).toBe(0);
    expect(container.querySelectorAll("[data-slot=item]").length).toBe(defaultAuth().socialProviders.length);
    unmount();
  });

  it("无账号且无提供商 → 仅标题，无行（空态）", () => {
    mockUseAuth.mockReturnValue({
      ...defaultAuth(),
      socialProviders: [],
    });
    mockUseListAccounts.mockReturnValue({ data: [], isPending: false });
    const { container, unmount } = renderLinkedAccounts();
    expect(container.textContent).toContain("关联账号");
    expect(rows(container).length).toBe(0);
    unmount();
  });
});
