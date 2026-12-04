/// <reference lib="dom" />

/**
 * OrganizationPeople 测试：成员表在前、邀请表在后。
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("./organization-members", () => ({
  OrganizationMembers: () => React.createElement("div", { "data-testid": "members" }),
}));

mock.module("./organization-invitations", () => ({
  OrganizationInvitations: () => React.createElement("div", { "data-testid": "invitations" }),
}));

const { OrganizationPeople } = await import("./organization-people");

afterEach(() => {
  document.body.innerHTML = "";
});

describe("OrganizationPeople", () => {
  it("按顺序渲染成员与邀请区块", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(React.createElement(OrganizationPeople));
    });

    const order = Array.from(container.firstElementChild?.children ?? []).map((child) =>
      child.getAttribute("data-testid"),
    );
    expect(order).toEqual(["members", "invitations"]);

    act(() => root.unmount());
  });

  it("透传 className 与容器属性", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(React.createElement(OrganizationPeople, { className: "custom-class", "data-testid": "people" }));
    });

    expect(container.querySelector('[data-testid="people"]')?.className).toContain("custom-class");

    act(() => root.unmount());
  });
});
