/// <reference lib="dom" />

/**
 * OrganizationsSettings 测试：组合组织列表与用户邀请。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("./organizations", () => ({
  Organizations: () => React.createElement("div", { "data-testid": "organizations" }),
}));

mock.module("./user-invitations", () => ({
  UserInvitations: () => React.createElement("div", { "data-testid": "user-invitations" }),
}));

const { OrganizationsSettings } = await import("./organizations-settings");

afterEach(() => {
  document.body.innerHTML = "";
});

describe("OrganizationsSettings", () => {
  it("渲染组织列表与邀请区块", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(React.createElement(OrganizationsSettings));
    });

    expect(container.querySelector('[data-testid="organizations"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="user-invitations"]')).not.toBeNull();
    expect(container.childElementCount).toBe(1);

    act(() => root.unmount());
  });

  it("透传 className 与容器属性", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        React.createElement(OrganizationsSettings, {
          className: "custom-class",
          "data-testid": "settings",
        }),
      );
    });

    const element = container.querySelector('[data-testid="settings"]');
    expect(element?.className).toContain("custom-class");

    act(() => root.unmount());
  });
});
