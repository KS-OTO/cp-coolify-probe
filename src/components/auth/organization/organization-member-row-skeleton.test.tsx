/// <reference lib="dom" />

/**
 * OrganizationMemberRowSkeleton 测试：showTeams 控制是否多渲染一列占位。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as authUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

// UserView 读取 session；骨架行只需稳定的空 session。
mock.module("@better-auth-ui/react", () => ({
  ...authUi,
  useAuth: () => ({ authClient: {} }),
  useSession: () => ({ data: null, isPending: true }),
}));

import { OrganizationMemberRowSkeleton } from "./organization-member-row-skeleton";

afterEach(() => {
  document.body.innerHTML = "";
});

function render(props: { showTeams?: boolean } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationMemberRowSkeleton, props));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationMemberRowSkeleton", () => {
  it("默认：用户占位 + 角色占位 + 操作占位", () => {
    const { container, unmount } = render();
    // UserView 占位（头像 + 2 行文本）+ 角色 + 操作
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(5);
    unmount();
  });

  it("showTeams：额外渲染一列团队占位", () => {
    const { container, unmount } = render({ showTeams: true });
    expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBe(6);
    unmount();
  });
});
